//! 反注入钩子规则：GamePP（游戏加加）等覆盖层软件会向所有进程注入钩子 DLL，
//! 其 IPC 依赖一组固定名字的命名内核对象（信号量 / 文件映射）。当这些对象的
//! 创建被拒绝（受限上下文）或主控服务无响应时，钩子代码进入失败重试循环，
//! 在深层调用链上拖爆主线程（窗口冻结、栈溢出、僵尸子进程）。
//!
//! 本规则 = 进程启动最早期，抢先创建观察到的全部对象名（哑对象）：
//! 钩子随后连接到这些哑对象（Create* 返回已存在对象的句柄也算成功），
//! IPC "建立"，重试风暴被中和。本机没有 GamePP 时，对象静默闲置，无副作用。
//!
//! 对象名来自本机实测日志（CreateSemaphore/CreateFileMapping 失败清单），
//! 覆盖 Local 与 Global 两种命名空间；创建为最佳努力，失败静默跳过。

#[cfg(windows)]
mod imp {
    use std::sync::Mutex;
    use std::sync::OnceLock;

    /// 钩子创建的信号量（观察到的名字）。
    const SEMAPHORE_NAMES: &[&str] = &[
        "_cond_sem__waiter_cond___CC_CONN__GAMEPP-IPC-OVERLAY",
        "_cond_sem__waiter_cond___WT_CONN__GAMEPP-IPC-OVERLAY",
        "_cond_sem__waiter_cond___RD_CONN__GAMEPP-IPC-OVERLAY",
    ];
    /// 钩子创建的文件映射（观察到的名字 + 同模式变体）。
    const MAPPING_NAMES: &[&str] = &[
        "__AC_CONN__GAMEPP-IPC-OVERLAY",
        "__CA_CONN__",
        "__CA_CONN__GAMEPP-IPC-OVERLAY",
        "__QU_CONN__64__8__GAMEPP-IPC-OVERLAY",
        "__CC_CONN__GAMEPP-IPC-OVERLAY",
    ];

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateSemaphoreW(
            attrs: *const u8,
            initial: i32,
            maximum: i32,
            name: *const u16,
        ) -> isize;
        fn CreateFileMappingW(
            file: isize,
            attrs: *const u8,
            protect: u32,
            max_high: u32,
            max_low: u32,
            name: *const u16,
        ) -> isize;
    }

    const INVALID_HANDLE: isize = -1;

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// 已创建/已打开的哑对象句柄。有意保持打开直至进程退出：
    /// 若句柄全部关闭且没有其他持有者，对象会消失，钩子会重建并回到重试风暴。
    static HELD: OnceLock<Mutex<Vec<isize>>> = OnceLock::new();

    pub fn shadow_gamepp_ipc() {
        let held = HELD.get_or_init(|| Mutex::new(Vec::new()));
        let mut ok = 0usize;
        let mut total = 0usize;
        for name in SEMAPHORE_NAMES.iter().chain(MAPPING_NAMES.iter()) {
            for namespace in ["", "Global\\"] {
                total += 1;
                let full = format!("{namespace}{name}");
                let w = wide(&full);
                let handle = unsafe {
                    if name.starts_with("_cond_sem") {
                        CreateSemaphoreW(std::ptr::null(), 0, 1, w.as_ptr())
                    } else {
                        CreateFileMappingW(
                            INVALID_HANDLE,
                            std::ptr::null(),
                            0x04, // PAGE_READWRITE
                            0,
                            4096,
                            w.as_ptr(),
                        )
                    }
                };
                // 有效句柄（含 ERROR_ALREADY_EXISTS 情形）→ 计入并持有
                if handle != 0 && handle != INVALID_HANDLE {
                    ok += 1;
                    if let Ok(mut v) = held.lock() {
                        v.push(handle);
                    }
                }
            }
        }
        if ok == 0 {
            eprintln!("[hookguard] no GamePP IPC objects shadowed (hook absent or blocked)");
        } else {
            eprintln!("[hookguard] shadowed {ok}/{total} GamePP IPC objects");
        }
    }
}

#[cfg(windows)]
pub use imp::shadow_gamepp_ipc;

#[cfg(not(windows))]
pub fn shadow_gamepp_ipc() {}

// Windows Shell 取视频封面 + 媒体属性（不依赖 ffmpeg）
// ---------------------------------------------------------------------------
// 为什么用 Shell：资源管理器显示的视频封面就是这套 API 出来的。系统自带的
// 缩略图/属性处理器已经覆盖了 mp4/mkv/mov/webm 等常见容器，所以只要资源
// 管理器能看到封面，本程序也能拿到——不需要内置任何解码器。
//
// 两个 API：
//   IShellItemImageFactory::GetImage  → HBITMAP（封面）
//   IPropertyStore::GetValue          → 宽/高/时长
//
// 两个实测踩过的坑（改这段代码前先读）：
//   1. 路径必须是**反斜杠**。正斜杠一律 E_INVALIDARG (0x80070057)。
//   2. 宽高在 FMTID_Media {64440491-…}，不在 FMTID_Video {64440490-…}。
//      用错 FMTID 会读出 385660000 这种荒谬值。
//
// 封面编码走 GDI+（系统自带），不引入任何 crate。

#![cfg(windows)]

use std::ffi::c_void;
use std::os::windows::ffi::OsStrExt;

#[repr(C)]
#[derive(Clone, Copy)]
struct GUID {
    d1: u32,
    d2: u16,
    d3: u16,
    d4: [u8; 8],
}

#[repr(C)]
#[derive(Clone, Copy)]
struct PROPERTYKEY {
    fmtid: GUID,
    pid: u32,
}

#[repr(C)]
struct SIZE {
    cx: i32,
    cy: i32,
}

#[repr(C)]
struct BITMAP {
    bm_type: u32,
    bm_width: i32,
    bm_height: i32,
    bm_width_bytes: i32,
    bm_planes: u16,
    bm_bits_pixel: u16,
    bm_bits: *mut u8,
}

#[repr(C)]
struct PROPVARIANT {
    vt: u16,
    r1: u16,
    r2: u16,
    r3: u16,
    data: [u64; 2],
}

#[repr(C)]
struct GdiplusStartupInput {
    version: u32,
    callback: *mut c_void,
    callback_data: *mut c_void,
    suppress_bg_thread: i32,
    suppress_external_codecs: i32,
}

// IShellItemImageFactory { BCC18B79-BA16-442F-80C4-8A59C30C463B }
const IID_IMAGE_FACTORY: GUID = GUID {
    d1: 0xBCC1_8B79,
    d2: 0xBA16,
    d3: 0x442F,
    d4: [0x80, 0xC4, 0x8A, 0x59, 0xC3, 0x0C, 0x46, 0x3B],
};
// IPropertyStore { 886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99 }
const IID_PROPERTY_STORE: GUID = GUID {
    d1: 0x886D_8EEB,
    d2: 0x8CF2,
    d3: 0x4446,
    d4: [0x8D, 0x02, 0xCD, 0xBA, 0x1D, 0xBD, 0xCF, 0x99],
};
// FMTID_Media { 64440491-4C8B-11D1-8B70-080036B11A03 }
const FMTID_MEDIA: GUID = GUID {
    d1: 0x6444_0491,
    d2: 0x4C8B,
    d3: 0x11D1,
    d4: [0x8B, 0x70, 0x08, 0x00, 0x36, 0xB1, 0x1A, 0x03],
};
// JPEG 编码器 { 557CF401-1A04-11D3-9A73-0000F81EF32E }
const CLSID_JPEG_ENCODER: GUID = GUID {
    d1: 0x557C_F401,
    d2: 0x1A04,
    d3: 0x11D3,
    d4: [0x9A, 0x73, 0x00, 0x00, 0xF8, 0x1E, 0xF3, 0x2E],
};

const SIIGBF_THUMBNAILONLY: u32 = 0x0000_0008;
const COINIT_APARTMENTTHREADED: u32 = 0x2;
const RPC_E_CHANGED_MODE: i32 = -2147417850i32; // 0x80010106

const VT_UI4: u16 = 19;
const VT_UI8: u16 = 21;
const VT_I4: u16 = 3;
const VT_INT: u16 = 22;
const VT_UINT: u16 = 23;

#[link(name = "shell32")]
extern "system" {
    fn SHCreateItemFromParsingName(
        path: *const u16,
        bind_ctx: *mut c_void,
        riid: *const GUID,
        out: *mut *mut c_void,
    ) -> i32;
    fn SHGetPropertyStoreFromParsingName(
        path: *const u16,
        bind_ctx: *mut c_void,
        flags: u32,
        riid: *const GUID,
        out: *mut *mut c_void,
    ) -> i32;
}

#[link(name = "ole32")]
extern "system" {
    fn CoInitializeEx(reserved: *mut c_void, coinit: u32) -> i32;
    fn CoUninitialize();
    fn PropVariantClear(pv: *mut PROPVARIANT) -> i32;
    fn CreateStreamOnHGlobal(hglobal: *mut c_void, delete_on_release: i32, out: *mut *mut c_void) -> i32;
    fn GetHGlobalFromStream(stream: *mut c_void, out: *mut *mut c_void) -> i32;
}

#[link(name = "gdi32")]
extern "system" {
    fn GetObjectW(obj: *mut c_void, size: i32, out: *mut c_void) -> i32;
    fn DeleteObject(obj: *mut c_void) -> i32;
}

#[link(name = "gdiplus")]
extern "system" {
    fn GdiplusStartup(token: *mut usize, input: *const GdiplusStartupInput, output: *mut c_void) -> i32;
    fn GdiplusShutdown(token: usize);
    fn GdipCreateBitmapFromHBITMAP(hbm: *mut c_void, hpal: *mut c_void, out: *mut *mut c_void) -> i32;
    fn GdipDisposeImage(image: *mut c_void) -> i32;
    fn GdipSaveImageToStream(
        image: *mut c_void,
        stream: *mut c_void,
        clsid: *const GUID,
        params: *const c_void,
    ) -> i32;
}

#[link(name = "kernel32")]
extern "system" {
    fn GlobalLock(mem: *mut c_void) -> *mut c_void;
    fn GlobalUnlock(mem: *mut c_void) -> i32;
    fn GlobalSize(mem: *mut c_void) -> usize;
}

/// 视频媒体属性。取不到的字段为 0，调用方据此决定是否显示。
#[derive(Clone, Copy, Default)]
pub struct MediaInfo {
    pub width: u32,
    pub height: u32,
    pub duration: f64,
}

/// Shell 要反斜杠路径；正斜杠会 E_INVALIDARG。
fn to_wide(path: &str) -> Vec<u16> {
    let normalized = path.replace('/', "\\");
    std::ffi::OsStr::new(&normalized)
        .encode_wide()
        .chain(Some(0))
        .collect()
}

unsafe fn vtable_slot(obj: *mut c_void, slot: usize) -> usize {
    let vtbl = *(obj as *mut *const usize);
    *vtbl.add(slot)
}

unsafe fn release(obj: *mut c_void) {
    if obj.is_null() {
        return;
    }
    let f: unsafe extern "system" fn(*mut c_void) -> u32 =
        std::mem::transmute(vtable_slot(obj, 2));
    f(obj);
}

/// 在本线程初始化 COM。返回 true 表示由本次调用完成初始化（需要配对 CoUninitialize）。
///
/// Tauri 的异步命令可能跑在已初始化为 MTA 的线程池线程上，那时会返回
/// RPC_E_CHANGED_MODE——COM 本来就可用了，直接继续，不要当成失败。
fn com_init() -> bool {
    let hr = unsafe { CoInitializeEx(std::ptr::null_mut(), COINIT_APARTMENTTHREADED) };
    if hr == RPC_E_CHANGED_MODE {
        return false;
    }
    hr == 0 || hr == 1 // S_OK / S_FALSE
}

/// 读宽高与时长。失败返回 None（不 panic、不阻塞）。
pub fn media_info(path: &str) -> Option<MediaInfo> {
    if !std::path::Path::new(path).is_file() {
        return None;
    }
    let owned = com_init();
    let result = media_info_inner(path);
    if owned {
        unsafe { CoUninitialize() };
    }
    result
}

fn media_info_inner(path: &str) -> Option<MediaInfo> {
    let wide = to_wide(path);
    let mut store: *mut c_void = std::ptr::null_mut();
    let hr = unsafe {
        SHGetPropertyStoreFromParsingName(
            wide.as_ptr(),
            std::ptr::null_mut(),
            0,
            &IID_PROPERTY_STORE,
            &mut store,
        )
    };
    if hr != 0 || store.is_null() {
        return None;
    }

    let get_value: unsafe extern "system" fn(
        *mut c_void,
        *const PROPERTYKEY,
        *mut PROPVARIANT,
    ) -> i32 = unsafe { std::mem::transmute(vtable_slot(store, 5)) };

    let read_num = |pid: u32| -> Option<u64> {
        let key = PROPERTYKEY { fmtid: FMTID_MEDIA, pid };
        let mut pv: PROPVARIANT = unsafe { std::mem::zeroed() };
        let r = unsafe { get_value(store, &key, &mut pv) };
        if r != 0 {
            return None;
        }
        let vt = pv.vt;
        let value = match vt {
            VT_UI4 | VT_UI8 | VT_I4 | VT_INT | VT_UINT => Some(pv.data[0]),
            _ => None,
        };
        unsafe { PropVariantClear(&mut pv) };
        value
    };

    // PID 3 = 宽, 4 = 高, 8 = 时长（100ns 为单位）
    let width = read_num(3).unwrap_or(0) as u32;
    let height = read_num(4).unwrap_or(0) as u32;
    let duration = read_num(8).map(|v| v as f64 / 10_000_000.0).unwrap_or(0.0);

    unsafe { release(store) };

    Some(MediaInfo {
        width,
        height,
        duration,
    })
}

/// 取封面并编码成 JPEG。max_side 是长边上限。
///
/// 失败返回 None（资源管理器也显示不出封面时就是这种结果），调用方退回占位图。
pub fn cover_jpeg(path: &str, max_side: u32) -> Option<Vec<u8>> {
    if !std::path::Path::new(path).is_file() {
        return None;
    }
    let owned = com_init();
    let result = cover_inner(path, max_side);
    if owned {
        unsafe { CoUninitialize() };
    }
    result
}

fn cover_inner(path: &str, max_side: u32) -> Option<Vec<u8>> {
    let wide = to_wide(path);
    let mut factory: *mut c_void = std::ptr::null_mut();
    let hr = unsafe {
        SHCreateItemFromParsingName(
            wide.as_ptr(),
            std::ptr::null_mut(),
            &IID_IMAGE_FACTORY,
            &mut factory,
        )
    };
    if hr != 0 || factory.is_null() {
        return None;
    }

    // GetImage 是 IUnknown(3) 之后的第 4 个槽
    let get_image: unsafe extern "system" fn(
        *mut c_void,
        SIZE,
        u32,
        *mut *mut c_void,
    ) -> i32 = unsafe { std::mem::transmute(vtable_slot(factory, 3)) };

    let mut hbmp: *mut c_void = std::ptr::null_mut();
    let side = max_side.max(16) as i32;
    let hr2 = unsafe {
        get_image(
            factory,
            SIZE { cx: side, cy: side },
            // 只加 THUMBNAILONLY：不加 BIGGERSIZEOK，系统才会缩到我们要的尺寸，
            // 而不是把 4K 原生帧整个丢回来。
            SIIGBF_THUMBNAILONLY,
            &mut hbmp,
        )
    };
    unsafe { release(factory) };

    if hr2 != 0 || hbmp.is_null() {
        return None;
    }

    // 确认位图确实有像素，避免把 0×0 交给编码器
    let mut bm: BITMAP = unsafe { std::mem::zeroed() };
    let got = unsafe {
        GetObjectW(
            hbmp,
            std::mem::size_of::<BITMAP>() as i32,
            &mut bm as *mut _ as *mut c_void,
        )
    };
    if got == 0 || bm.bm_width <= 0 || bm.bm_height <= 0 {
        unsafe { DeleteObject(hbmp) };
        return None;
    }

    let jpeg = encode_jpeg(hbmp);
    unsafe { DeleteObject(hbmp) };
    jpeg
}

/// HBITMAP → JPEG，走系统自带的 GDI+ 编码器。
fn encode_jpeg(hbmp: *mut c_void) -> Option<Vec<u8>> {
    let input = GdiplusStartupInput {
        version: 1,
        callback: std::ptr::null_mut(),
        callback_data: std::ptr::null_mut(),
        suppress_bg_thread: 1,
        suppress_external_codecs: 0,
    };
    let mut token: usize = 0;
    if unsafe { GdiplusStartup(&mut token, &input, std::ptr::null_mut()) } != 0 {
        return None;
    }

    let mut bitmap: *mut c_void = std::ptr::null_mut();
    let mut out: Option<Vec<u8>> = None;

    let created = unsafe { GdipCreateBitmapFromHBITMAP(hbmp, std::ptr::null_mut(), &mut bitmap) };
    if created == 0 && !bitmap.is_null() {
        let mut stream: *mut c_void = std::ptr::null_mut();
        // delete_on_release = TRUE：流释放时自动回收 HGLOBAL
        if unsafe { CreateStreamOnHGlobal(std::ptr::null_mut(), 1, &mut stream) } == 0
            && !stream.is_null()
        {
            let saved = unsafe {
                GdipSaveImageToStream(bitmap, stream, &CLSID_JPEG_ENCODER, std::ptr::null())
            };
            if saved == 0 {
                let mut hglobal: *mut c_void = std::ptr::null_mut();
                if unsafe { GetHGlobalFromStream(stream, &mut hglobal) } == 0
                    && !hglobal.is_null()
                {
                    let len = unsafe { GlobalSize(hglobal) };
                    let ptr = unsafe { GlobalLock(hglobal) };
                    if !ptr.is_null() && len > 0 {
                        let bytes = unsafe { std::slice::from_raw_parts(ptr as *const u8, len) };
                        out = Some(bytes.to_vec());
                    }
                    unsafe { GlobalUnlock(hglobal) };
                }
            }
            unsafe { release(stream) };
        }
        unsafe { GdipDisposeImage(bitmap) };
    }

    unsafe { GdiplusShutdown(token) };
    out.filter(|b| !b.is_empty())
}

/*
 * pudone 照片整理桌面版 — 桥接层 (bridge.js)
 * ------------------------------------------------------------------
 * 在站点应用脚本加载之前注入本文件，将浏览器 File System Access API
 * 替换为对桌面能力的调用：
 *   - Tauri 运行时        → window.__TAURI_INTERNALS__.invoke(cmd, args)
 *   - 开发/测试服务器     → HTTP POST /__pudapi/<cmd>
 * 两个后端实现完全相同的命令集，因此站点自身的前端逻辑一行不改。
 *
 * 模拟的 API 面（与站点代码实际使用的面一一对应）：
 *   window.showDirectoryPicker(opts)
 *   DirectoryHandle: values()/entries()/keys()/getDirectoryHandle/
 *                    getFileHandle/removeEntry/queryPermission/
 *                    requestPermission/isSameEntry/kind/name
 *   FileHandle:      getFile()/createWritable()/move()/
 *                    queryPermission/isSameEntry/kind/name
 *   getFile() 返回「懒加载 File 代理」：size/lastModified 来自目录
 *   枚举时的元数据，字节内容只在 arrayBuffer()/slice() 等被真正调用
 *   时才一次性读取 —— 与真实 FS API 的惰性行为一致，扫描阶段不为
 *   元数据传输任何文件字节。
 *   createWritable() 收到懒加载 File 代理时直接调用 Rust 的
 *   copy_file（备份/恢复/重命名的字节完全不经过 JS）。
 */
(function () {
  'use strict';
  if (window.__PUDBRIDGE__) return;

  // ---------------- 传输层 ----------------
  function resolveInvoke() {
    var g = window.__TAURI_INTERNALS__;
    if (g && typeof g.invoke === 'function') return function (cmd, args) { return g.invoke(cmd, args || {}); };
    var t = window.__TAURI__;
    if (t && t.core && typeof t.core.invoke === 'function') return function (cmd, args) { return t.core.invoke(cmd, args || {}); };
    return null;
  }
  var IS_TAURI = !!resolveInvoke();

  window.__PUDBRIDGE__ = { mode: IS_TAURI ? 'tauri' : 'http-dev' };

  function call(cmd, args) {
    if (IS_TAURI) {
      var inv = resolveInvoke();
      if (!inv) return Promise.reject(new Error('bridge: tauri invoke unavailable'));
      return inv(cmd, args || {});
    }
    return fetch('/__pudapi/' + cmd, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(args || {})
    }).then(function (r) {
      if (!r.ok) {
        return r.text().catch(function () { return ''; }).then(function (txt) {
          throw new Error('bridge:' + r.status + ' ' + txt);
        });
      }
      var ct = (r.headers.get('content-type') || '').toLowerCase();
      if (ct.indexOf('application/json') >= 0) return r.json();
      if (ct.indexOf('application/octet-stream') >= 0) return r.arrayBuffer();
      return r.text();
    });
  }

  function toU8(x) {
    if (x instanceof Uint8Array) return x;
    if (x instanceof ArrayBuffer) return new Uint8Array(x);
    if (x && x.buffer instanceof ArrayBuffer) return new Uint8Array(x.buffer, x.byteOffset || 0, x.byteLength);
    if (x && typeof x.byteLength === 'number') return new Uint8Array(x);
    if (Array.isArray(x)) return new Uint8Array(x);
    throw new Error('bridge: unexpected binary payload');
  }
  function u8ToB64(u8) {
    var s = '';
    for (var i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }

  // ---------------- 懒加载 Blob / File ----------------
  var MIME = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
    gif: 'image/gif', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif',
    bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff'
  };
  function mimeOf(name) {
    var i = name.lastIndexOf('.');
    return (i >= 0 && MIME[name.slice(i + 1).toLowerCase()]) || 'application/octet-stream';
  }

  function lazySlice(path, size, type, start, length) {
    var base = new Blob([], { type: type });
    var loaded = null;
    function load() {
      if (!loaded) {
        loaded = call('read_file_range', { path: path, offset: start, length: length })
          .then(toU8);
      }
      return loaded;
    }
    return new Proxy(base, {
      get: function (t, prop) {
        if (prop === 'size') return length;
        if (prop === 'type') return type;
        if (prop === '__poPath') return path;
        if (prop === '__poRange') return [start, length];
        if (prop === 'arrayBuffer' || prop === 'text' || prop === 'bytes') {
          return function () {
            return load().then(function (u8) {
              if (prop === 'arrayBuffer') return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
              if (prop === 'text') return new TextDecoder().decode(u8);
              return u8;
            });
          };
        }
        if (prop === 'stream') {
          return function () { return load().then(function (u8) { return new Blob([u8], { type: type }).stream(); }); };
        }
        if (prop === 'slice') {
          return function (s, e, ct) {
            var st = s === undefined ? 0 : (s < 0 ? Math.max(length + s, 0) : Math.min(s, length));
            var en = e === undefined ? length : (e < 0 ? Math.max(length + e, 0) : Math.min(e, length));
            var len = Math.max(0, en - st);
            return lazySlice(path, len, ct || type, start + st, len);
          };
        }
        var v = t[prop];
        return typeof v === 'function' ? v.bind(t) : v;
      }
    });
  }

  function makeLazyFile(path, name, size, mtime) {
    var type = mimeOf(name);
    var real = null;
    var raw = null;
    // 只读一次字节：arrayBuffer/text/bytes 直接基于同一份 Uint8Array，
    // 不再为每次读取额外构造 File 再复制一遍（扫描整读是热路径）。
    function loadRaw() {
      if (!raw) raw = call('read_file', { path: path }).then(toU8);
      return raw;
    }
    function load() {
      if (!real) {
        real = loadRaw().then(function (u8) {
          return new File([u8], name, { type: type, lastModified: mtime });
        });
      }
      return real;
    }
    var base = new File([], name, { type: type, lastModified: mtime });
    return new Proxy(base, {
      get: function (t, prop) {
        if (prop === 'size') return size;
        if (prop === 'lastModified') return mtime;
        if (prop === 'type') return type;
        if (prop === '__poPath') return path;
        if (prop === 'arrayBuffer' || prop === 'text' || prop === 'bytes') {
          return function () {
            return loadRaw().then(function (u8) {
              if (prop === 'arrayBuffer') {
                return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
              }
              if (prop === 'text') return new TextDecoder().decode(u8);
              return u8.slice();
            });
          };
        }
        if (prop === 'stream') {
          return function () { return load().then(function (f) { return f.stream(); }); };
        }
        if (prop === 'slice') {
          return function (start, end, ct) {
            var s = start === undefined ? 0 : (start < 0 ? Math.max(size + start, 0) : Math.min(start, size));
            var e = end === undefined ? size : (end < 0 ? Math.max(size + end, 0) : Math.min(end, size));
            var len = Math.max(0, e - s);
            return lazySlice(path, len, ct || type, s, len);
          };
        }
        var v = t[prop];
        return typeof v === 'function' ? v.bind(t) : v;
      }
    });
  }

  // ---------------- Handle 实现 ----------------
  function joinPath(dir, name) { return dir ? dir + '/' + name : name; }

  function PUDFileHandle(path, name, size, mtime) {
    this.kind = 'file';
    this.name = name;
    this.__poPath = path;
    this.__size = size == null ? null : size;
    this.__mtime = mtime == null ? null : mtime;
  }
  PUDFileHandle.prototype = {
    constructor: PUDFileHandle,
    get isFile() { return true; },
    get isDirectory() { return false; },
    queryPermission: function () { return Promise.resolve('granted'); },
    requestPermission: function () { return Promise.resolve('granted'); },
    isSameEntry: function (other) { return Promise.resolve(!!other && other.__poPath === this.__poPath); },
    getFile: function () {
      var self = this;
      return Promise.resolve().then(function () {
        if (self.__size == null || self.__mtime == null) {
          return call('stat_file', { path: self.__poPath }).then(function (st) {
            if (!st) throw new Error('NotFoundError');
            self.__size = st.size;
            self.__mtime = st.mtime;
          });
        }
      }).then(function () {
        return makeLazyFile(self.__poPath, self.name, self.__size, self.__mtime);
      });
    },
    createWritable: function (opts) {
      var self = this;
      var src = null, bufs = null, closed = false;
      function invalidate() { self.__size = null; self.__mtime = null; }
      var w = {
        type: 'writable',
        locked: false,
        write: function (data) {
          if (closed) return Promise.reject(new Error('InvalidStateError: writable closed'));
          if (src === null && bufs === null) {
            if (data && typeof data === 'object' && typeof data.__poPath === 'string' && typeof data.size === 'number') {
              src = data.__poPath;
              return Promise.resolve();
            }
            bufs = [];
          } else if (src !== null && !(data && typeof data === 'object' && typeof data.__poPath === 'string')) {
            return Promise.reject(new Error('bridge: mixed write payloads'));
          }
          return Promise.resolve().then(function () {
            if (data instanceof Blob) {
              return data.arrayBuffer().then(function (b) { bufs.push(new Uint8Array(b)); });
            }
            if (data instanceof ArrayBuffer) { bufs.push(new Uint8Array(data)); return; }
            if (ArrayBuffer.isView(data)) { bufs.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)); return; }
            if (typeof data === 'string') { bufs.push(new TextEncoder().encode(data)); return; }
            throw new Error('bridge: unsupported write payload');
          });
        },
        truncate: function () { return Promise.resolve(); },
        close: function () {
          if (closed) return Promise.resolve();
          closed = true;
          if (src !== null) {
            return call('copy_file', { src: src, dst: self.__poPath }).then(invalidate);
          }
          if (bufs !== null && bufs.length) {
            var total = 0;
            bufs.forEach(function (b) { total += b.length; });
            var out = new Uint8Array(total);
            var off = 0;
            bufs.forEach(function (b) { out.set(b, off); off += b.length; });
            return call('write_file', { path: self.__poPath, data: u8ToB64(out) }).then(invalidate);
          }
          return call('truncate_file', { path: self.__poPath }).then(invalidate);
        }
      };
      return Promise.resolve(w);
    },
    move: function (destDir, newName) {
      var self = this;
      return call('move_file', { src: self.__poPath, dstDir: destDir.__poPath, name: newName }).then(function () {
        self.__poPath = joinPath(destDir.__poPath, newName);
        self.name = newName;
        self.__size = null;
        self.__mtime = null;
      });
    }
  };

  function PUDDirHandle(path, name) {
    this.kind = 'directory';
    this.name = name;
    this.__poPath = path;
  }
  PUDDirHandle.prototype = {
    constructor: PUDDirHandle,
    get isDirectory() { return true; },
    get isFile() { return false; },
    queryPermission: function () { return Promise.resolve('granted'); },
    requestPermission: function () { return Promise.resolve('granted'); },
    isSameEntry: function (other) { return Promise.resolve(!!other && other.__poPath === this.__poPath); },
    values: async function* () {
      var entries = await call('list_dir', { path: this.__poPath });
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        var full = joinPath(this.__poPath, e.name);
        if (e.kind === 'directory') {
          yield new PUDDirHandle(full, e.name);
        } else {
          // 扫描遍历目录时就把 视频 的 相对->绝对 映射建起来。
          // 缓存命中的扫描不会调用 analyze，这里是不依赖分析的唯一登记点。
          // （registerAbs 定义在下方缩略图 IIFE 里，通过 window 暴露；非视频自动忽略）
          if (window.__pudRegisterAbs) window.__pudRegisterAbs(full);
          yield new PUDFileHandle(full, e.name, e.size, e.mtime);
        }
      }
    },
    entries: async function* () {
      for await (var h of this.values()) yield [h.name, h];
    },
    keys: async function* () {
      for await (var h of this.values()) yield h.name;
    },
    getDirectoryHandle: function (name, opts) {
      var p = joinPath(this.__poPath, name);
      var self = this;
      if (opts && opts.create) {
        return call('ensure_dir', { path: p }).then(function () { return new PUDDirHandle(p, name); });
      }
      return call('dir_exists', { path: p }).then(function (ok) {
        if (!ok) throw new Error('NotFoundError');
        return new PUDDirHandle(p, name);
      });
    },
    getFileHandle: function (name, opts) {
      var p = joinPath(this.__poPath, name);
      if (opts && opts.create) {
        return Promise.resolve(new PUDFileHandle(p, name, null, null));
      }
      return call('stat_file', { path: p }).then(function (st) {
        if (!st) throw new Error('NotFoundError');
        return new PUDFileHandle(p, name, st.size, st.mtime);
      });
    },
    removeEntry: function (name, opts) {
      var full = joinPath(this.__poPath, name);
      return call('delete_entry', {
        path: full,
        recursive: !!(opts && opts.recursive),
        // 删除用户照片 → 进系统回收站（可还原）。
        // 目录不会整体丢进回收站：Rust 侧会把里面的每个文件逐个送进去，
        // 回收站里看到的是一张张照片，能单独还原。
        toTrash: true
      });
    }
  };

  // ---------------- window.showDirectoryPicker ----------------
  window.showDirectoryPicker = function (options) {
    return call('pick_directory', {}).then(function (p) {
      if (!p || !p.path) {
        var err = new Error('The user aborted the request.');
        err.name = 'AbortError';
        throw err;
      }
      return new PUDDirHandle(p.path, p.name);
    });
  };

  // ---------------- Service Worker：离线包内无意义，安全禁用 ----------------
  try {
    var noopSw = {
      register: function () { return Promise.reject(new Error('bridge: sw disabled')); },
      getRegistration: function () { return Promise.resolve(undefined); },
      getRegistrations: function () { return Promise.resolve([]); },
      addEventListener: function () {},
      removeEventListener: function () {},
      ready: new Promise(function () {})
    };
    if (!('serviceWorker' in navigator)) {
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: noopSw });
    } else {
      var sw = navigator.serviceWorker;
      sw.register = noopSw.register;
      sw.getRegistrations = noopSw.getRegistrations;
    }
  } catch (e) { /* 忽略 */ }

  // ---------------- IndexedDB「最近文件夹」句柄的可克隆化 ----------------
  // 站点把 FileSystemDirectoryHandle 结构化克隆进 IndexedDB 的 meta/recent。
  // 模拟句柄含函数无法克隆，这里对 meta 存储做两点包装：
  //   put('recent')  → 把句柄替换为纯数据 {kind,name,__poPath}
  //   get('recent')  → 读取后把纯数据还原为 PUDDirHandle
  // 任何一步失败都静默降级（最近列表为空，不影响其他功能）。
  try {
    var idbWrapped = typeof WeakSet === 'function' ? new WeakSet() : null;
    function reviveRecents(v) {
      if (Array.isArray(v)) {
        v.forEach(function (e) {
          if (e && e.handle && typeof e.handle === 'object' &&
              typeof e.handle.__poPath === 'string' && !e.handle.values) {
            e.handle = new PUDDirHandle(e.handle.__poPath, e.handle.name || '');
          }
        });
      }
      return v;
    }
    function plainHandle(h) {
      if (h && typeof h === 'object' && typeof h.__poPath === 'string') {
        return { kind: 'directory', name: h.name, __poPath: h.__poPath };
      }
      return h;
    }
    var origOpen = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function () {
      var req = origOpen.apply(this, arguments);
      req.addEventListener('success', function () {
        var db = req.result;
        try {
          if (idbWrapped && idbWrapped.has(db)) return;
          if (idbWrapped) idbWrapped.add(db);
          var origTx = db.transaction.bind(db);
          db.transaction = function (stores, mode) {
            var tx = origTx(stores, mode);
            var origOs = tx.objectStore.bind(tx);
            tx.objectStore = function (name) {
              var store = origOs(name);
              if (name !== 'meta') return store;
              var origGet = store.get.bind(store);
              store.get = function (key) {
                var r = origGet(key);
                if (key === 'recent') {
                  r.addEventListener('success', function () {
                    try { reviveRecents(r.result); } catch (e) { /* 忽略 */ }
                  });
                }
                return r;
              };
              var origPut = store.put.bind(store);
              store.put = function (value, key) {
                if (key === 'recent' && Array.isArray(value)) {
                  value = value.map(function (e) {
                    return (e && e.handle) ? Object.assign({}, e, { handle: plainHandle(e.handle) }) : e;
                  });
                }
                return origPut(value, key);
              };
              return store;
            };
            return tx;
          };
        } catch (e) { /* 忽略 */ }
      });
      return req;
    };
  } catch (e) { /* 忽略 */ }

  // ---------------- 用系统默认应用打开（与资源管理器双击一致） ----------------
  /*
   * order：当前视图的可见顺序（分组顺序 + 组内排序）。
   * 看图软件只会按「文件所在目录」的顺序翻页，所以必须把顺序一并交给 Rust，
   * 由它建一个按序号命名的临时镜像目录，再打开其中对应的那一个；
   * 同一个视图再预览另一张时，Rust 会复用已开的窗口并在里面翻过去。
   * 不传 order 时退回原来的单文件打开行为。
   */
  window.__pudOpen = {
    open: function (path, order) {
      if (Array.isArray(order) && order.length) {
        return call('open_in_view', { path: path, order: order })
          .catch(function () { return call('open_with_default', { path: path }); });
      }
      return call('open_with_default', { path: path });
    }
  };

  // ---------------- 视频分析（Rust 侧 SHA-256 + probe） ----------------
  // 视频 goTo 站点 Worker 的 createImageBitmap 无法解码视频字节，
  // 由 Rust 侧 analyze_video 完成：SHA-256 + 容器元数据。
  // 缩略图不在扫描阶段生成，见下方 thumb()。
  window.__pudVideo = {
    analyze: function (path, needSha) {
      return call('analyze_video', { path: path, needSha: needSha !== false }).then(function (r) {
        if (!r) throw new Error('analyze_video: empty result');
        // 登记绝对路径，供按需缩略图反查（data-pid 是相对路径）
        try { if (window.__pudRegisterAbs) window.__pudRegisterAbs(path); } catch (e) {}
        var out = {
          sha: r.sha,
          width: r.width || 0,
          height: r.height || 0,
          duration: r.duration || 0,
          bitrate: r.bitrate || 0,
          blur: typeof r.blur === 'number' ? r.blur : -1,
          decodeFailed: !!r.decode_failed,
          error: r.error || null
        };
        if (out.error === 'meta-unavailable' && !window.__pudNoFfWarned) {
          window.__pudNoFfWarned = true;
          try {
            alert('这个视频的元数据读取不到（资源管理器也显示不出缩略图时会这样）。\n\n当前视频仅列出条目与文件指纹，重复检测仍然可用；照片功能不受影响。');
          } catch (e) { /* 忽略 */ }
        }
        return out;
      });
    },
    // 按需取缩略图：Rust 侧带磁盘缓存（键=路径+体积+修改时间），
    // 封面由 Windows Shell 提供，重复请求同一文件直接走缓存。
    thumb: function (path) {
      return call('video_thumb', { path: path }).then(function (bytes) {
        if (!bytes || !bytes.length) throw new Error('video_thumb: empty');
        var u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        return new Blob([u8], { type: 'image/jpeg' });
      });
    }
  };

  // ---------------- 视频缩略图按需加载 ----------------
  /*
   * 扫描阶段不再生成缩略图（Rust 侧 analyze 只做 SHA-256 + probe）。
   * 没有缩略图时，卡片渲染的是一个占位 <span>（不是 <img>），所以这里
   * 直接监听带 data-pid 的卡片元素本身。
   *
   * 好处：
   *   - 只解码视口内的条目（虚拟滚动下通常 10~20 个），而不是全部
   *   - Rust 侧有磁盘缓存，二次打开同一文件夹接近零成本
   *   - 完全不改站点前端代码，全部逻辑集中在 bridge
   */
  (function () {
    var VIDEO_RE = /\.(mp4|m4v|mov|mkv|webm|avi|wmv|flv|mpg|mpeg|ts|3gp)$/i;
    var done = Object.create(null);      // 绝对路径 -> objectURL
    var inflight = Object.create(null);  // 绝对路径 -> Promise
    var queued = 0;
    var MAX_CONCURRENT = 3;              // 与扫描的 4 路并发错开，避免抢 CPU

    // data-pid 存的是「相对扫描根目录」的路径，要拼成绝对路径才能交给 Rust。
    // 登记发生在两处：
    //   ① PUDDirHandle.values() —— 每次扫描遍历目录都会走，缓存命中时也有
    //   ② __pudVideo.analyze() —— 真正做分析时（覆盖 webkitdirectory 兜底路径）
    // 只靠 ② 不够：缓存命中时 To() 直接回调结果并 return，根本不调 analyze，
    // 映射表会空着，卡片与详情面板就都拿不到缩略图。
    var ABS = Object.create(null);        // 相对路径 -> 绝对路径
    var AMBIG = Object.create(null);      // 该相对路径对应多个不同绝对路径

    // 供扫描与分析调用：把绝对路径按各级后缀登记，卡片渲染时即可反查。
    // 只登记视频：照片走站点自己的 blob 缩略图，不需要这张表，
    // 上万张照片全登记会白占内存。
    function registerAbs(absPath) {
      if (!absPath || !VIDEO_RE.test(absPath)) return;
      var norm = absPath.replace(/\\/g, '/');
      // 逐级后缀都登记，覆盖 data-pid 可能的相对层级
      var parts = norm.split('/');
      for (var i = 1; i < parts.length; i++) {
        var key = parts.slice(i).join('/');
        var prev = ABS[key];
        if (prev === undefined) {
          if (!AMBIG[key]) ABS[key] = absPath;
        } else if (prev !== absPath) {
          // 不同目录下有同名文件：宁可不显示，也绝不显示错的那张
          AMBIG[key] = true;
          delete ABS[key];
        }
      }
    }
    window.__pudRegisterAbs = registerAbs;

    // 相对路径 -> 绝对路径。歧义的判为无法解析（退回占位图，不串图）。
    function resolvePath(p) {
      if (!p) return null;
      if (/^[a-zA-Z]:[\\/]/.test(p)) return p;      // 已是绝对路径
      if (AMBIG[p]) return null;
      return ABS[p] || null;
    }

    function cardPath(el) {
      var p = el && el.getAttribute ? el.getAttribute('data-pid') : null;
      if (!p || !VIDEO_RE.test(p)) return null;
      return resolvePath(p);
    }

    // 供详情面板复用卡片那张缩略图：传相对或绝对路径，返回已缓存的 objectURL。
    // 未加载完返回 null，加载完成后广播 'pud-thumb' 让面板重渲染。
    window.__pudThumbUrl = function (p) {
      var abs = resolvePath(p);
      return abs ? (done[abs] || null) : null;
    };

    // 找到卡片里的占位节点并换成 <img>
    function applyThumb(el, url) {
      if (!el || !el.isConnected) return;
      var holder = el.querySelector('.relative');
      if (!holder) return;
      var old = holder.querySelector('img[data-pudthumb]');
      if (old) { old.src = url; return; }
      var ph = holder.querySelector('span');
      var img = document.createElement('img');
      img.src = url;
      img.alt = '';
      img.draggable = false;
      img.setAttribute('data-pudthumb', '1');
      img.className = 'w-full h-full object-cover';
      if (ph) holder.replaceChild(img, ph);
      else holder.appendChild(img);
    }

    function request(path, el) {
      if (done[path]) { applyThumb(el, done[path]); return; }
      if (inflight[path]) {
        inflight[path].then(function (u) { if (u) applyThumb(el, u); });
        return;
      }
      if (queued >= MAX_CONCURRENT) {
        setTimeout(function () { request(path, el); }, 150);
        return;
      }
      queued++;
      inflight[path] = window.__pudVideo.thumb(path).then(function (blob) {
        var url = URL.createObjectURL(blob);
        done[path] = url;
        return url;
      }).catch(function () {
        return null;
      }).then(function (url) {
        queued--;
        delete inflight[path];
        if (url) {
          applyThumb(el, url);
          // 通知详情面板：它可能在缩略图到达前就已渲染
          try { window.dispatchEvent(new Event('pud-thumb')); } catch (e) { /* 忽略 */ }
        }
        return url;
      });
    }

    var io = null;
    function ensureObserver() {
      if (io || typeof IntersectionObserver !== 'function') return io;
      io = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          var e = entries[i];
          if (!e.isIntersecting) continue;
          var el = e.target;
          io.unobserve(el);
          el.__pudObs = 0;
          var p = cardPath(el);
          if (p) request(p, el);
        }
      }, { rootMargin: '200px' });
      return io;
    }

    function scan() {
      var ob = ensureObserver();
      if (!ob) return;
      var cards = document.querySelectorAll('[data-pid]');
      for (var i = 0; i < cards.length; i++) {
        var el = cards[i];
        if (el.__pudObs) continue;
        var p = cardPath(el);
        if (!p) continue;              // 照片交给原有逻辑
        if (done[p]) { applyThumb(el, done[p]); continue; }
        el.__pudObs = 1;
        ob.observe(el);
      }
    }

    var scanRaf = 0;
    function scheduleScan() {
      if (scanRaf) return;
      if (typeof requestAnimationFrame === 'function') {
        scanRaf = requestAnimationFrame(function () { scanRaf = 0; scan(); });
      } else {
        scanRaf = setTimeout(function () { scanRaf = 0; scan(); }, 16);
      }
    }
    function boot() {
      scan();
      if (typeof MutationObserver === 'function') {
        var mo = new MutationObserver(scheduleScan);
        mo.observe(document.body, { childList: true, subtree: true });
      }
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  })();

  // ---------------- 顶栏自动收起：唤出箭头 + 胶囊隐藏 ----------------
  /*
   * 胶囊模式 3 秒无悬停会把 header 收起来（React 里控制 padding）。
   * 收起后需要在原位置留一个可点的箭头把人唤回来。
   *
   * 两个要点：
   *   - 箭头是 bridge 插进 body 的独立 <button>，不碰 React 树；
   *     显隐用内联样式，避免与站点 Tailwind 优先级打架。
   *   - 胶囊本体必须**彻底消失**：header 虽然 py-0 + overflow-hidden，
   *     但过渡中途胶囊仍可能露一点，而且 flex 子元素位移后仍占布局高度。
   *     所以收起时同时给胶囊 position:absolute（脱离布局）+ 位移淡出，
   *     并用内联样式写（Tailwind 的 opacity-100 会盖过普通选择器）。
   */
  (function () {
    var ARROW_ID = 'pud-pill-reveal';
    var arrow = null;
    var pillSaved = null;   // 保存胶囊原始内联样式，恢复时还原

    function makeArrow() {
      if (document.getElementById(ARROW_ID)) { arrow = document.getElementById(ARROW_ID); return; }
      var el = document.createElement('button');
      el.id = ARROW_ID;
      el.type = 'button';
      el.setAttribute('aria-label', '展开顶栏');
      el.title = '展开顶栏';
      el.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" ' +
        'fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">' +
        '<polyline points="6 9 12 15 18 9"></polyline></svg>';
      // 内联样式：默认隐藏；无边框无外轮廓
      el.style.cssText = [
        'position:fixed', 'top:0', 'left:50%', 'transform:translateX(-50%)',
        'width:38px', 'height:22px', 'border:0', 'outline:none',
        'border-radius:0 0 10px 10px',
        'background:rgba(29,29,31,.9)', 'color:#fff',
        'display:flex', 'align-items:center', 'justify-content:center',
        'cursor:pointer', 'box-shadow:0 4px 12px rgba(0,0,0,.08)', 'z-index:51',
        'opacity:0', 'pointer-events:none',
        'transition:opacity .2s ease',
      ].join(';');

      function reveal() {
        var h = document.querySelector('header.pud-pill-header');
        if (!h) return;
        // React 的 onMouseEnter 由 mouseover 委托实现，
        // 直接派发 mouseenter（不冒泡）React 收不到，必须发 mouseover。
        h.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
        h.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        /*
         * mouseover 会把 pudHover 置为 true，而真实指针并没有进 header，
         * 于是永远不会有 mouseout 把它改回 false —— 3 秒计时器就再也不启动，
         * 唤出一次之后胶囊再也不会自动收起。
         *
         * 但复位**不能和 mouseover 在同一帧**：React 18 会把同一帧内的
         * setState 批处理合并，pudSetHover(true) 和 pudSetHover(false)
         * 一起提交，最终 hover 仍是 false → 效果是「点了没反应」
         * （实测：真实点击确实到达箭头，click 事件 isTrusted=true，
         *   但 header 的 hidden 状态不变）。
         * 所以延后 150ms 再复位：先让展开的那次更新真正提交，
         * 再清掉 hover 让 3 秒计时器重新开始。
         */
        setTimeout(function () {
          if (h.matches(':hover')) return;   // 指针真在 header 上，交给浏览器自己的 mouseout
          h.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, cancelable: true }));
          h.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
        }, 150);
      }
      /*
       * 唤出必须只由 click 触发，**不能挂 mouseenter**。
       *
       * 踩过的坑：鼠标移到箭头上时 mouseenter 先把胶囊展开了，
       * 而箭头和胶囊在屏幕上几乎同一位置（箭头 top:0 高 22px，
       * 胶囊展开后中心就在那附近）。指针没动，但指针下方已经换成了
       * 胶囊按钮 —— 紧接着的 mouseup / click 就落到了胶囊上，
       * 触发胶囊自己的 onClick:()=>xe(!1)，立刻切回浅色顶栏。
       * 用户看到的就是「点箭头没反应」（实际是展开又马上被点回去了）。
       *
       * 所以：只监听 click。展开只发生在完整的点击之后，
       * 那时这次点击的事件已经结束，不会误触胶囊。
       */
      el.addEventListener('click', reveal);

      document.body.appendChild(el);
      arrow = el;
    }

    function sync() {
      if (!arrow) makeArrow();
      var h = document.querySelector('header.pud-pill-header');
      var on = !!h && h.classList.contains('pud-pill-hidden');

      // ① 箭头显隐
      arrow.style.opacity = on ? '1' : '0';
      arrow.style.pointerEvents = on ? 'auto' : 'none';

      // ② 胶囊彻底隐藏：脱离布局 + 位移淡出
      var pill = h ? h.querySelector('.pud-pill') : null;
      if (pill) {
        if (on) {
          if (pillSaved === null) {
            pillSaved = {
              position: pill.style.position,
              transform: pill.style.transform,
              opacity: pill.style.opacity,
              pointerEvents: pill.style.pointerEvents,
            };
          }
          pill.style.position = 'absolute';
          pill.style.transform = 'translateY(-140%) scale(.96)';
          pill.style.opacity = '0';
          pill.style.pointerEvents = 'none';
        } else if (pillSaved !== null) {
          pill.style.position = pillSaved.position;
          pill.style.transform = pillSaved.transform;
          pill.style.opacity = pillSaved.opacity;
          pill.style.pointerEvents = pillSaved.pointerEvents;
          pillSaved = null;
        }
      }
    }

    function boot() {
      makeArrow();
      sync();
      if (typeof MutationObserver === 'function') {
        new MutationObserver(sync).observe(document.body, {
          attributes: true, attributeFilter: ['class'], subtree: true, childList: true,
        });
      }
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  })();

  // ---------------- 缓存管理（「更多」侧边栏的「清理缓存」） ----------------
  /*
   * 缓存分两块，清理时一起清：
   *   ① 磁盘：%TEMP%\pudone-thumbs 的视频封面 JPEG（Rust 命令）
   *   ② IndexedDB 的 cache 仓：照片/视频的 sha、dHash、EXIF、缩略图等分析结果
   *
   * 不动 meta 仓，所以「最近打开文件夹」和设置都保留。
   * 清完 ② 只影响速度（下次扫描重算），不影响正确性。
   */
  window.__pudCache = {
    size: function () {
      return call('thumb_cache_size').then(function (n) {
        return Number(n) || 0;
      }).catch(function () { return 0; });
    },
    clear: function () {
      return call('clear_thumb_cache').then(function (n) {
        return Number(n) || 0;
      }).catch(function () { return 0; });
    }
  };

  // 清 IndexedDB 的 cache 仓（站点自己的分析结果缓存）
  window.__pudClearIdbCache = function () {
    return new Promise(function (resolve) {
      var req;
      try { req = indexedDB.open('pudone-photo-organizer'); } catch (e) { resolve(0); return; }
      req.onerror = function () { resolve(0); };
      req.onsuccess = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('cache')) { db.close(); resolve(0); return; }
        var tx;
        try { tx = db.transaction('cache', 'readwrite'); } catch (e) { db.close(); resolve(0); return; }
        var cleared = 0;
        try {
          var store = tx.objectStore('cache');
          var cnt = store.count();
          cnt.onsuccess = function () { cleared = cnt.result || 0; };
          store.clear();
        } catch (e) { /* 忽略 */ }
        tx.oncomplete = function () { db.close(); resolve(cleared); };
        tx.onerror = function () { db.close(); resolve(0); };
        tx.onabort = function () { db.close(); resolve(0); };
      };
    });
  };

  // 字节数格式化（侧边栏显示用）
  window.__pudFmtCache = function (n) {
    if (n == null) return '…';
    var v = Number(n) || 0;
    if (v < 1024) return v + ' B';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
    if (v < 1024 * 1024 * 1024) return (v / 1024 / 1024).toFixed(1) + ' MB';
    return (v / 1024 / 1024 / 1024).toFixed(2) + ' GB';
  };

  // 侧边栏打开时刷新一次占用
  window.__pudRefreshCacheSize = function () {
    if (typeof window.__pudSetCache !== 'function') return;
    window.__pudCache.size().then(function (n) { window.__pudSetCache(n); });
  };

  // ---------------- 路由守卫：只允许照片整理页面（其余页面一律删除） ----------------
  (function () {
    var ALLOW = /^\/(zh|zhHant|ja|es)?\/?photo-organizer(\/guide)?\/?([?#].*)?$/;
    function blocked(p) { return !!p && !ALLOW.test(p); }
    function enforce(p) {
      if (!blocked(p)) return false;
      try { history.replaceState(null, '', '/zh/photo-organizer'); } catch (e) {}
      try { window.dispatchEvent(new PopStateEvent('popstate')); } catch (e) {}
      return true;
    }
    var ps = history.pushState, rs = history.replaceState;
    function wrap(orig) {
      return function (state, title, url) {
        try {
          if (typeof url === 'string') {
            var p = new URL(url, location.origin).pathname;
            if (blocked(p)) { enforce('/zh/photo-organizer'); return undefined; }
          }
        } catch (e) { /* 忽略 */ }
        return orig.apply(this, arguments);
      };
    }
    history.pushState = wrap(ps);
    history.replaceState = wrap(rs);
    window.addEventListener('popstate', function () { enforce(location.pathname); });
    enforce(location.pathname);
  })();

  // ---------------- 指南页悬浮按钮（↑回顶；白底黑字 + 1px 黑轮廓） ----------------
  // ↑：下滑超过 240px 后出现，点击回顶。（❓帮助按钮仅在工具页落地态，由前端渲染）
  (function () {
    var btnTop = null;
    function isGuide() { return /\/photo-organizer\/guide\/?$/.test(location.pathname); }
    function mkTop() {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', '回到顶部');
      b.title = '回到顶部';
      b.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" style="width:20px;height:20px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg>';
      b.style.cssText = 'position:fixed;right:12px;bottom:12px;width:40px;height:40px;border-radius:9999px;background:#fff;color:#000;border:none;outline:1px solid rgba(0,0,0,.12);outline-offset:0;display:none;align-items:center;justify-content:center;z-index:60;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.08);';
      b.addEventListener('click', function () { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); } });
      return b;
    }
    function ensure() {
      if (!document.body) return;
      if (!isGuide()) {
        if (btnTop && !btnTop.isConnected) btnTop = null;
        return;
      }
      if (!btnTop || !btnTop.isConnected) { btnTop = mkTop(); document.body.appendChild(btnTop); }
    }
    function scrollYMax() {
      var y = window.pageYOffset || document.documentElement.scrollTop || 0;
      var fx = document.querySelector('div.fixed.overflow-auto');
      if (fx) y = Math.max(y, fx.scrollTop);
      return y;
    }
    function onScroll() {
      if (btnTop) btnTop.style.display = isGuide() && scrollYMax() > 240 ? 'flex' : 'none';
    }
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('resize', onScroll);
    var ps1 = history.pushState, rs1 = history.replaceState;
    function afterNav() { setTimeout(function () { ensure(); onScroll(); }, 80); }
    history.pushState = function () { var r = ps1.apply(this, arguments); afterNav(); return r; };
    history.replaceState = function () { var r = rs1.apply(this, arguments); afterNav(); return r; };
    window.addEventListener('popstate', afterNav);
    if (document.body) { ensure(); onScroll(); } else { document.addEventListener('DOMContentLoaded', function () { ensure(); onScroll(); }); }
  })();

  // ---------------- 顶栏返回键显隐（文件处理界面与指南页显示，首页隐藏） ----------------
  (function () {
    var backBtn = null;
    function isGuide() { return /\/photo-organizer\/guide\/?$/.test(location.pathname); }
    function gridState() {
      var bs = document.querySelectorAll('button');
      for (var i = 0; i < bs.length; i++) {
        var t = bs[i].textContent || '';
        if (t.indexOf('\uD83D\uDCFC') !== -1 || t.indexOf('\uD83D\uDCFD') !== -1 || t.indexOf('\uD83C\uDF9E') !== -1) return true;
      }
      return false;
    }
    function syncBack() {
      if (!document.body) return;
      if (!backBtn || !backBtn.isConnected) {
        var p = document.querySelector('header svg path[d="M19 12H5"]');
        backBtn = p ? p.closest('a') : null;
      }
      if (!backBtn) return;
      backBtn.style.display = (isGuide() || gridState()) ? '' : 'none';
    }
    var t1 = null;
    new MutationObserver(function () {
      if (t1) return;
      t1 = setTimeout(function () { t1 = null; try { syncBack(); } catch (e) {} }, 120);
    }).observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener('popstate', function () { setTimeout(syncBack, 120); });
    if (document.body) syncBack(); else document.addEventListener('DOMContentLoaded', syncBack);
  })();
  // ---------------- Apple Style 视觉层（只覆盖样式，不改任何功能与逻辑） ----------------
  /*
   * 上游样式全部在 Tailwind 的 @layer 里，本段故意不写 layer，因此不用改上游分片、
   * 也不用改 pin 指纹就能覆盖；变量用 html:root / html.dark 提高特异性，与加载顺序无关。
   * 配色收敛为 Apple 灰阶 + 蓝 #0071e3，绿 #34c759 / 红 #ff3b30 只留给状态与错误。
   */
  (function () {
    // 覆盖层以外链样式表注入：打包后 Tauri 会给 style-src 追加 nonce，
    // nonce 存在时 'unsafe-inline' 失效，运行时新建的 <style> 元素会被 CSP 拦掉；
    // 同源 <link rel="stylesheet"> 走 style-src 'self'，不受影响。
    var link = document.createElement('link');
    link.id = 'pud-apple-style';
    link.rel = 'stylesheet';
    link.href = '/apple-style.css';
    (document.head || document.documentElement).appendChild(link);
  })();
  // ---------------- 排序下拉 Apple 化（保留原 select 与 onChange 逻辑，仅替换系统原生弹层外观） ----------------
  // WebView2 将原生 select 弹层交给 OS 绘制，CSS 无法覆盖其面板与选项；此处拦截左键 mousedown 默认动作，
  // 用 body 下 fixed 定位的轻量面板呈现选项，选中时经原生 prototype setter 写回 value 并派发 change，交由 React 原 onChange 处理。
  (function () {
    var SORT_SEL = 'div.items-center.ml-1.shrink-0 > select';
    var nativeValSet = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    var menu = null, curSel = null, activeIdx = -1, closeTimer = null, items = [], bound = new WeakSet();

    function isSortSelect(s) {
      if (!s || s.tagName !== 'SELECT' || !s.matches || !s.matches(SORT_SEL) || s.options.length !== 4) return false;
      return s.options[0].value === 'time' && s.options[1].value === 'name' && s.options[2].value === 'size' && s.options[3].value === 'dim';
    }
    function positionMenu() {
      if (!menu || !curSel || !curSel.isConnected) return;
      var r = curSel.getBoundingClientRect();
      var left = r.left;
      if (left + menu.offsetWidth > window.innerWidth - 8) left = Math.max(8, window.innerWidth - menu.offsetWidth - 8);
      menu.style.left = left + 'px';
      menu.style.top = (r.bottom + 6) + 'px';
    }
    function syncSelected() {
      if (!menu || !curSel) return;
      for (var i = 0; i < items.length; i++) {
        var on = items[i].getAttribute('data-val') === curSel.value;
        items[i].className = 'pud-sort-option' + (on ? ' pud-selected' : '') + (i === activeIdx ? ' pud-active' : '');
      }
    }
    function closeMenu(instant) {
      if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
      var m = menu;
      menu = null; curSel = null; activeIdx = -1; items = [];
      if (!m) return;
      m.classList.remove('pud-open');
      if (instant) { if (m.parentNode) m.parentNode.removeChild(m); }
      else closeTimer = setTimeout(function () { closeTimer = null; if (m.parentNode) m.parentNode.removeChild(m); }, 210);
    }
    function choose(idx) {
      if (!curSel || !items[idx]) return;
      var val = items[idx].getAttribute('data-val');
      var sel = curSel;
      closeMenu();
      if (sel.value !== val) {
        nativeValSet.call(sel, val);
        sel.dispatchEvent(new Event('input', { bubbles: true }));
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      sel.focus({ preventScroll: true });
    }
    function openMenu(sel) {
      closeMenu(true);
      curSel = sel;
      activeIdx = sel.selectedIndex >= 0 ? sel.selectedIndex : 0;
      menu = document.createElement('div');
      menu.className = 'pud-sort-menu';
      menu.setAttribute('role', 'listbox');
      items = [];
      for (var i = 0; i < sel.options.length; i++) (function (opt, idx) {
        var it = document.createElement('div');
        it.className = 'pud-sort-option';
        it.setAttribute('data-val', opt.value);
        it.setAttribute('role', 'option');
        var label = document.createElement('span');
        label.textContent = opt.textContent;
        var check = document.createElement('span');
        check.className = 'pud-sort-check';
        check.setAttribute('aria-hidden', 'true');
        check.textContent = '\u2713';
        it.appendChild(label);
        it.appendChild(check);
        it.addEventListener('mouseenter', function () { activeIdx = idx; syncSelected(); });
        it.addEventListener('mousedown', function (e) { e.preventDefault(); e.stopPropagation(); });
        it.addEventListener('click', function (e) { e.stopPropagation(); choose(idx); });
        menu.appendChild(it);
        items.push(it);
      })(sel.options[i], i);
      document.body.appendChild(menu);
      positionMenu();
      syncSelected();
      var m = menu;
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { if (m.isConnected) m.classList.add('pud-open'); });
      });
    }
    function bindSelect(sel) {
      if (bound.has(sel) || !isSortSelect(sel)) return;
      bound.add(sel);
      sel.addEventListener('mousedown', function (e) {
        if (e.button !== 0) return;
        e.preventDefault();
        sel.focus({ preventScroll: true });
        if (menu && curSel === sel) closeMenu(); else openMenu(sel);
      });
      sel.addEventListener('keydown', function (e) {
        var openHere = !!(menu && curSel === sel);
        if (e.key === 'Escape' && menu) {
          e.preventDefault(); e.stopPropagation(); closeMenu(); return;
        }
        if (e.key === 'Tab') { if (openHere) closeMenu(); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (!openHere) {
            if (!menu) openMenu(sel);
            return;
          }
          if (e.key === 'Enter' || e.key === ' ') { choose(activeIdx); return; }
          var n = items.length;
          activeIdx = (activeIdx + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
          syncSelected();
        }
      });
      sel.addEventListener('change', function () { if (curSel === sel) syncSelected(); });
    }
    function scan() {
      var list = document.querySelectorAll(SORT_SEL);
      for (var i = 0; i < list.length; i++) bindSelect(list[i]);
      if (menu && (!curSel || !curSel.isConnected)) closeMenu(true);
    }
    document.addEventListener('mousedown', function (e) {
      if (!menu) return;
      if (!menu.contains(e.target) && e.target !== curSel) closeMenu();
    }, true);
    window.addEventListener('scroll', function (e) {
      if (menu && !(e.target && menu.contains(e.target))) closeMenu();
    }, true);
    window.addEventListener('resize', function () { if (menu) positionMenu(); });
    var pending = null;
    new MutationObserver(function () {
      if (pending) return;
      pending = setTimeout(function () { pending = null; scan(); }, 80);
    }).observe(document.documentElement, { childList: true, subtree: true });
    if (document.body) scan(); else document.addEventListener('DOMContentLoaded', scan);
  })();

  // ---------------- 调试辅助 ----------------
  window.__PUD__ = {
    call: call,
    isTauri: function () { return !!resolveInvoke(); },
    mode: window.__PUDBRIDGE__.mode
  };
})();

// Bandeja do sistema (System Tray) e arranque automático no Windows, em Rust puro (Win32 FFI).

#![cfg(target_os = "windows")]

use std::ffi::c_void;
use std::mem::{size_of, zeroed};
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicIsize, Ordering};

type HWND = *mut c_void;
type HINSTANCE = *mut c_void;
type HICON = *mut c_void;
type HMENU = *mut c_void;
type HKEY = isize;
type LRESULT = isize;
type WPARAM = usize;
type LPARAM = isize;

const WM_USER: u32 = 0x0400;
const WM_TRAY: u32 = WM_USER + 1;
const WM_DESTROY: u32 = 0x0002;
const WM_CLOSE: u32 = 0x0010;
const WM_COMMAND: u32 = 0x0111;
const WM_LBUTTONUP: isize = 0x0202;
const WM_LBUTTONDBLCLK: isize = 0x0203;
const WM_RBUTTONUP: isize = 0x0205;
const WM_CONTEXTMENU: isize = 0x007B;

const NIM_ADD: u32 = 0x00000000;
const NIM_DELETE: u32 = 0x00000002;
const NIF_MESSAGE: u32 = 0x00000001;
const NIF_ICON: u32 = 0x00000002;
const NIF_TIP: u32 = 0x00000004;

const MF_STRING: u32 = 0x0000;
const MF_SEPARATOR: u32 = 0x0800;
const MF_CHECKED: u32 = 0x0008;
const MF_UNCHECKED: u32 = 0x0000;
const TPM_RIGHTBUTTON: u32 = 0x0002;
const TPM_BOTTOMALIGN: u32 = 0x0020;

const SW_SHOWNORMAL: i32 = 1;

const ID_ABRIR: usize = 1001;
const ID_ARRANQUE: usize = 1002;
const ID_SAIR: usize = 1003;

const HKEY_CURRENT_USER: HKEY = 0x80000001u32 as i32 as isize;
const KEY_READ: u32 = 0x20019;
const KEY_SET_VALUE: u32 = 0x0002;
const REG_SZ: u32 = 1;
const CHAVE_RUN: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const NOME_VALOR_RUN: &str = "OficinaDiscord";

static JANELA_BANDEJA: AtomicIsize = AtomicIsize::new(0);
static PORTA_PAINEL: AtomicIsize = AtomicIsize::new(6490);

#[repr(C)]
struct POINT {
    x: i32,
    y: i32,
}

#[repr(C)]
struct MSG {
    hwnd: HWND,
    message: u32,
    w_param: WPARAM,
    l_param: LPARAM,
    time: u32,
    pt: POINT,
}

#[repr(C)]
struct WNDCLASSW {
    style: u32,
    lpfn_wnd_proc: Option<unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM) -> LRESULT>,
    cb_cls_extra: i32,
    cb_wnd_extra: i32,
    h_instance: HINSTANCE,
    h_icon: HICON,
    h_cursor: *mut c_void,
    h_br_background: *mut c_void,
    lpsz_menu_name: *const u16,
    lpsz_class_name: *const u16,
}

#[repr(C)]
struct NOTIFYICONDATAW {
    cb_size: u32,
    hwnd: HWND,
    u_id: u32,
    u_flags: u32,
    u_callback_message: u32,
    h_icon: HICON,
    sz_tip: [u16; 128],
    dw_state: u32,
    dw_state_mask: u32,
    sz_info: [u16; 256],
    u_timeout_or_version: u32,
    sz_info_title: [u16; 64],
    dw_info_flags: u32,
    guid_item: [u8; 16],
    h_balloon_icon: HICON,
}

#[link(name = "kernel32")]
extern "system" {
    fn GetModuleHandleW(lp_module_name: *const u16) -> HINSTANCE;
}

#[link(name = "user32")]
extern "system" {
    fn RegisterClassW(lp_wnd_class: *const WNDCLASSW) -> u16;
    fn CreateWindowExW(
        dw_ex_style: u32,
        lp_class_name: *const u16,
        lp_window_name: *const u16,
        dw_style: u32,
        x: i32,
        y: i32,
        n_width: i32,
        n_height: i32,
        hwnd_parent: HWND,
        h_menu: HMENU,
        h_instance: HINSTANCE,
        lp_param: *mut c_void,
    ) -> HWND;
    fn DefWindowProcW(hwnd: HWND, msg: u32, w_param: WPARAM, l_param: LPARAM) -> LRESULT;
    fn GetMessageW(lp_msg: *mut MSG, hwnd: HWND, min: u32, max: u32) -> i32;
    fn TranslateMessage(lp_msg: *const MSG) -> i32;
    fn DispatchMessageW(lp_msg: *const MSG) -> LRESULT;
    fn PostQuitMessage(n_exit_code: i32);
    fn PostMessageW(hwnd: HWND, msg: u32, w_param: WPARAM, l_param: LPARAM) -> i32;
    fn DestroyWindow(hwnd: HWND) -> i32;
    fn CreatePopupMenu() -> HMENU;
    fn AppendMenuW(h_menu: HMENU, u_flags: u32, u_id_new_item: usize, lp_new_item: *const u16) -> i32;
    fn TrackPopupMenu(
        h_menu: HMENU,
        u_flags: u32,
        x: i32,
        y: i32,
        n_reserved: i32,
        hwnd: HWND,
        prc_rect: *const c_void,
    ) -> i32;
    fn DestroyMenu(h_menu: HMENU) -> i32;
    fn GetCursorPos(lp_point: *mut POINT) -> i32;
    fn SetForegroundWindow(hwnd: HWND) -> i32;
    fn CreateIcon(
        h_instance: HINSTANCE,
        n_width: i32,
        n_height: i32,
        c_planes: u8,
        c_bits_pixel: u8,
        lpb_and_bits: *const u8,
        lpb_xor_bits: *const u8,
    ) -> HICON;
    fn DestroyIcon(h_icon: HICON) -> i32;
    fn LoadIconW(h_instance: HINSTANCE, lp_icon_name: *const u16) -> HICON;
}

#[link(name = "shell32")]
extern "system" {
    fn Shell_NotifyIconW(dw_message: u32, lp_data: *const NOTIFYICONDATAW) -> i32;
    fn ShellExecuteW(
        hwnd: HWND,
        lp_operation: *const u16,
        lp_file: *const u16,
        lp_parameters: *const u16,
        lp_directory: *const u16,
        n_show_cmd: i32,
    ) -> isize;
}

#[link(name = "advapi32")]
extern "system" {
    fn RegOpenKeyExW(
        h_key: HKEY,
        lp_sub_key: *const u16,
        ul_options: u32,
        sam_desired: u32,
        phk_result: *mut HKEY,
    ) -> i32;
    fn RegQueryValueExW(
        h_key: HKEY,
        lp_value_name: *const u16,
        lp_reserved: *mut u32,
        lp_type: *mut u32,
        lp_data: *mut u8,
        lpcb_data: *mut u32,
    ) -> i32;
    fn RegSetValueExW(
        h_key: HKEY,
        lp_value_name: *const u16,
        reserved: u32,
        dw_type: u32,
        lp_data: *const u8,
        cb_data: u32,
    ) -> i32;
    fn RegDeleteValueW(h_key: HKEY, lp_value_name: *const u16) -> i32;
    fn RegCloseKey(h_key: HKEY) -> i32;
}

/// Converte uma string UTF-8 em UTF-16 terminada por zero para a API Win32.
fn para_wide(texto: &str) -> Vec<u16> {
    texto.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Abre um URL no navegador padrão sem piscar janelas de consola.
pub fn abrir_url(url: &str) {
    let op = para_wide("open");
    let destino = para_wide(url);
    unsafe {
        ShellExecuteW(null_mut(), op.as_ptr(), destino.as_ptr(), null(), null(), SW_SHOWNORMAL);
    }
}

/// Indica se o arranque automático com o Windows está ativo no Registry (HKCU\...\Run).
pub fn arranque_ativo() -> bool {
    let sub = para_wide(CHAVE_RUN);
    let nome = para_wide(NOME_VALOR_RUN);
    let mut hkey: HKEY = 0;
    unsafe {
        if RegOpenKeyExW(HKEY_CURRENT_USER, sub.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
            return false;
        }
        let mut tipo: u32 = 0;
        let mut tamanho: u32 = 0;
        let res = RegQueryValueExW(hkey, nome.as_ptr(), null_mut(), &mut tipo, null_mut(), &mut tamanho);
        RegCloseKey(hkey);
        res == 0 && tamanho > 0
    }
}

/// Ativa ou desativa o arranque automático silencioso com o Windows (sem precisar de admin).
pub fn definir_arranque(ativo: bool) -> Result<(), String> {
    let sub = para_wide(CHAVE_RUN);
    let nome = para_wide(NOME_VALOR_RUN);
    let mut hkey: HKEY = 0;
    unsafe {
        let rc = RegOpenKeyExW(HKEY_CURRENT_USER, sub.as_ptr(), 0, KEY_SET_VALUE, &mut hkey);
        if rc != 0 {
            return Err(format!("Não foi possível abrir o Registry do Windows (erro {rc})."));
        }
        let resultado = if ativo {
            let exe = std::env::current_exe()
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .to_string();
            let comando = format!("\"{exe}\" --silencioso");
            let dados = para_wide(&comando);
            let bytes = (dados.len() * 2) as u32;
            let rc_set = RegSetValueExW(
                hkey,
                nome.as_ptr(),
                0,
                REG_SZ,
                dados.as_ptr() as *const u8,
                bytes,
            );
            if rc_set == 0 {
                Ok(())
            } else {
                Err(format!("Não foi possível gravar o arranque automático (erro {rc_set})."))
            }
        } else {
            let rc_del = RegDeleteValueW(hkey, nome.as_ptr());
            if rc_del == 0 || rc_del == 2 {
                Ok(())
            } else {
                Err(format!("Não foi possível remover o arranque automático (erro {rc_del})."))
            }
        };
        RegCloseKey(hkey);
        resultado
    }
}

/// Pede à janela oculta da bandeja para encerrar a aplicação de forma limpa.
pub fn pedir_saida() {
    let hwnd = JANELA_BANDEJA.load(Ordering::Relaxed) as HWND;
    if !hwnd.is_null() {
        unsafe {
            PostMessageW(hwnd, WM_CLOSE, 0, 0);
        }
    } else {
        std::process::exit(0);
    }
}

/// Desenha um ícone 16×16 laranja com anel escuro da Oficina para a bandeja do sistema.
fn criar_icone_oficina() -> HICON {
    let mut xor_bgra = [0u8; 16 * 16 * 4];
    let mut and_mask = [0u8; 16 * 2];

    for y in 0..16 {
        for x in 0..16 {
            let dx = x as f32 - 7.5;
            let dy = y as f32 - 7.5;
            let dist = (dx * dx + dy * dy).sqrt();
            let idx = (y * 16 + x) * 4;
            if dist > 7.4 {
                let byte_idx = y * 2 + (x / 8);
                let bit = 7 - (x % 8);
                and_mask[byte_idx] |= 1 << bit;
            } else if dist > 5.2 || dist < 2.6 {
                // Fundo escuro #171a20 no rebordo e centro
                xor_bgra[idx] = 0x20;
                xor_bgra[idx + 1] = 0x1a;
                xor_bgra[idx + 2] = 0x17;
                xor_bgra[idx + 3] = 0xff;
            } else {
                // Anel laranja Oficina #f0883e (em BGRA)
                xor_bgra[idx] = 0x3e;
                xor_bgra[idx + 1] = 0x88;
                xor_bgra[idx + 2] = 0xf0;
                xor_bgra[idx + 3] = 0xff;
            }
        }
    }

    unsafe {
        let icone = CreateIcon(
            null_mut(),
            16,
            16,
            1,
            32,
            and_mask.as_ptr(),
            xor_bgra.as_ptr(),
        );
        if !icone.is_null() {
            icone
        } else {
            LoadIconW(null_mut(), 32512 as *const u16)
        }
    }
}

/// Mostra o menu de clique direito junto ao ícone da bandeja.
unsafe fn mostrar_menu(hwnd: HWND) {
    let menu = CreatePopupMenu();
    if menu.is_null() {
        return;
    }
    let txt_abrir = para_wide("Abrir painel (127.0.0.1)");
    let txt_arranque = para_wide("Iniciar com o Windows");
    let txt_sair = para_wide("Sair do OficinaDiscord");

    let estado_arranque = if arranque_ativo() { MF_CHECKED } else { MF_UNCHECKED };
    AppendMenuW(menu, MF_STRING, ID_ABRIR, txt_abrir.as_ptr());
    AppendMenuW(menu, MF_STRING | estado_arranque, ID_ARRANQUE, txt_arranque.as_ptr());
    AppendMenuW(menu, MF_SEPARATOR, 0, null());
    AppendMenuW(menu, MF_STRING, ID_SAIR, txt_sair.as_ptr());

    let mut pt = POINT { x: 0, y: 0 };
    GetCursorPos(&mut pt);
    SetForegroundWindow(hwnd);
    TrackPopupMenu(menu, TPM_RIGHTBUTTON | TPM_BOTTOMALIGN, pt.x, pt.y, 0, hwnd, null());
    PostMessageW(hwnd, 0, 0, 0);
    DestroyMenu(menu);
}

/// Callback da janela oculta que recebe cliques no ícone da bandeja.
unsafe extern "system" fn proc_janela(hwnd: HWND, msg: u32, w_param: WPARAM, l_param: LPARAM) -> LRESULT {
    match msg {
        WM_TRAY => {
            match l_param {
                WM_LBUTTONUP | WM_LBUTTONDBLCLK => {
                    let porta = PORTA_PAINEL.load(Ordering::Relaxed);
                    abrir_url(&format!("http://127.0.0.1:{porta}/"));
                }
                WM_RBUTTONUP | WM_CONTEXTMENU => {
                    mostrar_menu(hwnd);
                }
                _ => {}
            }
            0
        }
        WM_COMMAND => {
            match w_param & 0xffff {
                ID_ABRIR => {
                    let porta = PORTA_PAINEL.load(Ordering::Relaxed);
                    abrir_url(&format!("http://127.0.0.1:{porta}/"));
                }
                ID_ARRANQUE => {
                    let _ = definir_arranque(!arranque_ativo());
                }
                ID_SAIR => {
                    DestroyWindow(hwnd);
                }
                _ => {}
            }
            0
        }
        WM_CLOSE => {
            DestroyWindow(hwnd);
            0
        }
        WM_DESTROY => {
            PostQuitMessage(0);
            0
        }
        _ => DefWindowProcW(hwnd, msg, w_param, l_param),
    }
}

/// Cria o ícone na bandeja do Windows e corre o ciclo de mensagens até o utilizador sair.
pub fn correr_bandeja(porta: u16) {
    PORTA_PAINEL.store(porta as isize, Ordering::Relaxed);
    unsafe {
        let h_instance = GetModuleHandleW(null());
        let classe = para_wide("OficinaDiscordTrayClass");
        let titulo = para_wide("Oficina Discord");

        let wc = WNDCLASSW {
            style: 0,
            lpfn_wnd_proc: Some(proc_janela),
            cb_cls_extra: 0,
            cb_wnd_extra: 0,
            h_instance,
            h_icon: null_mut(),
            h_cursor: null_mut(),
            h_br_background: null_mut(),
            lpsz_menu_name: null(),
            lpsz_class_name: classe.as_ptr(),
        };
        RegisterClassW(&wc);

        let hwnd = CreateWindowExW(
            0,
            classe.as_ptr(),
            titulo.as_ptr(),
            0,
            0,
            0,
            0,
            0,
            null_mut(),
            null_mut(),
            h_instance,
            null_mut(),
        );
        if hwnd.is_null() {
            loop {
                std::thread::sleep(std::time::Duration::from_secs(60));
            }
        }
        JANELA_BANDEJA.store(hwnd as isize, Ordering::Relaxed);

        let icone = criar_icone_oficina();
        let mut nid: NOTIFYICONDATAW = zeroed();
        nid.cb_size = size_of::<NOTIFYICONDATAW>() as u32;
        nid.hwnd = hwnd;
        nid.u_id = 1;
        nid.u_flags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
        nid.u_callback_message = WM_TRAY;
        nid.h_icon = icone;
        let tip = para_wide("Oficina Discord — Jogos no navegador");
        let n = tip.len().min(nid.sz_tip.len() - 1);
        nid.sz_tip[..n].copy_from_slice(&tip[..n]);

        Shell_NotifyIconW(NIM_ADD, &nid);

        let mut msg: MSG = zeroed();
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        Shell_NotifyIconW(NIM_DELETE, &nid);
        DestroyIcon(icone);
        JANELA_BANDEJA.store(0, Ordering::Relaxed);
    }
}

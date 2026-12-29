//go:build windows

package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	webview2 "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/pkg/edge"
)

func showError(msg string) {
	user32 := syscall.NewLazyDLL("user32.dll")
	p, _ := syscall.UTF16PtrFromString(msg)
	t, _ := syscall.UTF16PtrFromString("Erro")
	user32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(p)), uintptr(unsafe.Pointer(t)), 0x10)
}

func openURL(u string) error {
	return exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Start()
}

func runWindow(cfg Config, dataDir, url string, ota *Ota) {
	// o go-webview2 mostra a janela dentro de NewWithOptions: o que muda o aspeto tem de entrar antes, na criação
	finishWindow := func(uintptr) {}
	if !cfg.Fullscreen && (cfg.CustomTitlebar() || cfg.Remember()) {
		runtime.LockOSThread()
		finishWindow = hookWindow(cfg, dataDir)
	}
	w := webview2.NewWithOptions(webview2.WebViewOptions{
		DataPath: filepath.Join(dataDir, "WebViewData"),
		WindowOptions: webview2.WindowOptions{
			Title:  cfg.Name,
			Width:  uint(cfg.W()),
			Height: uint(cfg.H()),
			Center: true,
		},
	})
	if w == nil {
		fatalf("Não foi possível iniciar o WebView2.\nInstale o Microsoft Edge WebView2 Runtime.")
	}
	defer w.Destroy()
	mainHwnd = uintptr(w.Window())
	finishWindow(mainHwnd)
	setWindowIcon(mainHwnd)
	markInstance(mainHwnd)
	setupBridge(w, "windows", ota)
	guardNavigation(w)
	if cfg.Fullscreen {
		hwnd := uintptr(w.Window())
		w.Dispatch(func() { goFullscreen(hwnd) })
	}
	w.Navigate(url)
	w.Run()
}

// ───────────────────────── ligações externas ─────────────────────────
// O go-webview2 não expõe os eventos de navegação: pedem-se diretamente ao ICoreWebView2 (COM). Os números são as
// posições na tabela de funções do WebView2.h, que a Microsoft não muda.

const (
	comAddNavigationStarting = 7  // ICoreWebView2::add_NavigationStarting
	comAddNewWindowRequested = 44 // ICoreWebView2::add_NewWindowRequested
	comArgsGetURI            = 3  // get_Uri, nos argumentos dos dois eventos
	comNavigationPutCancel   = 8  // ICoreWebView2NavigationStartingEventArgs::put_Cancel
	comNewWindowPutHandled   = 6  // ICoreWebView2NewWindowRequestedEventArgs::put_Handled
)

type comObject struct{ vtbl *[64]uintptr }

func (o *comObject) call(slot int, a ...uintptr) uintptr {
	r, _, _ := syscall.SyscallN(o.vtbl[slot], append([]uintptr{uintptr(unsafe.Pointer(o))}, a...)...)
	return r
}

// Objeto COM com um só método útil (Invoke). Fica em navHandlers para o Go não o libertar.
type comHandler struct{ vtbl *[4]uintptr }

var navHandlers []*comHandler

// putSlot: função de args que diz "eu trato disto" (cancelar a navegação ou a janela nova).
func newNavHandler(putSlot int) *comHandler {
	h := &comHandler{vtbl: &[4]uintptr{
		syscall.NewCallback(func(_, _ uintptr, out *uintptr) uintptr {
			*out = 0
			return 0x80004002 // QueryInterface: E_NOINTERFACE
		}),
		syscall.NewCallback(func(_ uintptr) uintptr { return 1 }),
		syscall.NewCallback(func(_ uintptr) uintptr { return 1 }),
		syscall.NewCallback(func(_, _ uintptr, args *comObject) uintptr {
			var p *uint16
			if args.call(comArgsGetURI, uintptr(unsafe.Pointer(&p))) != 0 || p == nil {
				return 0
			}
			n := 0
			for *(*uint16)(unsafe.Add(unsafe.Pointer(p), n*2)) != 0 {
				n++
			}
			target := syscall.UTF16ToString(unsafe.Slice(p, n))
			syscall.NewLazyDLL("ole32.dll").NewProc("CoTaskMemFree").Call(uintptr(unsafe.Pointer(p)))
			if divertNav(target) {
				args.call(putSlot, 1)
			}
			return 0
		}),
	}}
	navHandlers = append(navHandlers, h)
	return h
}

// A janela principal só mostra páginas da app (ver guard.go). Uma iframe de fora não passa por aqui: abre onde está.
func guardNavigation(w webview2.WebView) {
	defer func() {
		if r := recover(); r != nil { // só se a biblioteca mudar por dentro; a chave da ponte continua a valer
			fmt.Fprintln(os.Stderr, "ligações externas:", r)
		}
	}()
	chromium := (*edge.Chromium)(reflect.ValueOf(w).Elem().FieldByName("browser").Elem().UnsafePointer())
	core := (*comObject)(reflect.ValueOf(chromium).Elem().FieldByName("webview").UnsafePointer())
	var token int64
	for _, e := range [][2]int{{comAddNavigationStarting, comNavigationPutCancel}, {comAddNewWindowRequested, comNewWindowPutHandled}} {
		if r := core.call(e[0], uintptr(unsafe.Pointer(newNavHandler(e[1]))), uintptr(unsafe.Pointer(&token))); r != 0 {
			fmt.Fprintf(os.Stderr, "ligações externas: erro %#x\n", r)
		}
	}
}

// "fullscreen": true no app.json: janela sem moldura que cobre o monitor onde está.
func goFullscreen(hwnd uintptr) {
	const (
		gwlStyle          = ^uintptr(15) // -16
		wsOverlappedWin   = 0x00CF0000
		monitorPriority   = 1
		swpNoOwnerZOrder  = 0x0200
		swpFrameChanged   = 0x0020
	)
	user32 := syscall.NewLazyDLL("user32.dll")
	getLong := user32.NewProc("GetWindowLongPtrW")
	setLong := user32.NewProc("SetWindowLongPtrW")
	style, _, _ := getLong.Call(hwnd, gwlStyle)
	setLong.Call(hwnd, gwlStyle, style&^wsOverlappedWin)
	mon, _, _ := user32.NewProc("MonitorFromWindow").Call(hwnd, monitorPriority)
	var mi struct {
		Size    uint32
		Monitor [4]int32 // left, top, right, bottom
		Work    [4]int32
		Flags   uint32
	}
	mi.Size = uint32(unsafe.Sizeof(mi))
	if ok, _, _ := user32.NewProc("GetMonitorInfoW").Call(mon, uintptr(unsafe.Pointer(&mi))); ok == 0 {
		return
	}
	user32.NewProc("SetWindowPos").Call(hwnd, 0,
		uintptr(mi.Monitor[0]), uintptr(mi.Monitor[1]),
		uintptr(mi.Monitor[2]-mi.Monitor[0]), uintptr(mi.Monitor[3]-mi.Monitor[1]),
		swpNoOwnerZOrder|swpFrameChanged)
}

// ───────────────────────── barra de título própria ("titlebar": "custom") ─────────────────────────
// Sem WS_CAPTION a janela perde a barra do sistema; o WS_THICKFRAME fica, para se poder redimensionar.

var winUser32 = syscall.NewLazyDLL("user32.dll")

type monitorInfo struct {
	Size    uint32
	Monitor [4]int32 // left, top, right, bottom
	Work    [4]int32
	Flags   uint32
}

const gwlStyleIndex = ^uintptr(15) // -16

// "#RGB", "#RRGGBB" ou "#AARRGGBB" -> COLORREF (0x00BBGGRR)
func colorRef(s string) (uint32, bool) {
	s = strings.TrimPrefix(strings.TrimSpace(s), "#")
	switch len(s) {
	case 3:
		s = string([]byte{s[0], s[0], s[1], s[1], s[2], s[2]})
	case 8:
		s = s[2:]
	case 6:
	default:
		return 0, false
	}
	v, err := strconv.ParseUint(s, 16, 32)
	if err != nil {
		return 0, false
	}
	return uint32(v>>16&0xff | v&0xff00 | v&0xff<<16), true
}

func setCustomStyle(hwnd uintptr, background string) {
	const wsCaption = 0x00C00000
	style, _, _ := winUser32.NewProc("GetWindowLongPtrW").Call(hwnd, gwlStyleIndex)
	winUser32.NewProc("SetWindowLongPtrW").Call(hwnd, gwlStyleIndex, style&^wsCaption)
	// A faixa de redimensionar no topo é pintada pelo DWM: sem isto fica clara.
	// 20 = modo escuro; 34 e 35 = cor da borda e da barra (só Windows 11; no 10 a chamada falha sem efeito).
	proc := syscall.NewLazyDLL("dwmapi.dll").NewProc("DwmSetWindowAttribute")
	set := func(attr uintptr, v uint32) { proc.Call(hwnd, attr, uintptr(unsafe.Pointer(&v)), 4) }
	set(20, 1)
	if c, ok := colorRef(background); ok {
		set(34, c)
		set(35, c)
	}
	// NOSIZE | NOMOVE | NOZORDER | NOACTIVATE | FRAMECHANGED
	winUser32.NewProc("SetWindowPos").Call(hwnd, 0, 0, 0, 0, 0, 0x0001|0x0002|0x0004|0x0010|0x0020)
}

func monitorOf(hwnd uintptr) (monitorInfo, bool) {
	mon, _, _ := winUser32.NewProc("MonitorFromWindow").Call(hwnd, 2) // o mais próximo
	var mi monitorInfo
	mi.Size = uint32(unsafe.Sizeof(mi))
	ok, _, _ := winUser32.NewProc("GetMonitorInfoW").Call(mon, uintptr(unsafe.Pointer(&mi)))
	return mi, ok != 0
}

// Sem barra de sistema, maximizar taparia a barra de tarefas: limita a janela à área de trabalho do monitor.
func fitWorkArea(hwnd, lp uintptr) {
	mi, ok := monitorOf(hwnd)
	if !ok {
		return
	}
	var frame [4]int32 // quanto a moldura de redimensionar sai para fora da área útil
	style, _, _ := winUser32.NewProc("GetWindowLongPtrW").Call(hwnd, gwlStyleIndex)
	winUser32.NewProc("AdjustWindowRectEx").Call(uintptr(unsafe.Pointer(&frame)), style, 0, 0)
	height := mi.Work[3] - mi.Work[1]
	if mi.Work == mi.Monitor {
		height-- // barra de tarefas escondida automaticamente: 1 px livre para ela poder voltar
	}
	// MINMAXINFO: ptReserved, ptMaxSize, ptMaxPosition, ptMinTrackSize, ptMaxTrackSize (x, y)
	mm := (*[10]int32)(unsafe.Pointer(lp))
	mm[2] = mi.Work[2] - mi.Work[0] + frame[2] - frame[0]
	mm[3] = height + frame[3] - frame[1]
	mm[4] = mi.Work[0] - mi.Monitor[0] + frame[0]
	mm[5] = mi.Work[1] - mi.Monitor[1] + frame[1]
}

// Grava onde a janela está. Maximizada ou minimizada, grava o tamanho "normal" para onde ela volta.
func rememberWindow(hwnd uintptr, cfg Config, dir string) {
	var wp struct {
		Length, Flags, ShowCmd uint32
		Min, Max               [2]int32
		Normal                 [4]int32
	}
	wp.Length = uint32(unsafe.Sizeof(wp))
	if ok, _, _ := winUser32.NewProc("GetWindowPlacement").Call(hwnd, uintptr(unsafe.Pointer(&wp))); ok == 0 {
		return
	}
	zoomed, _, _ := winUser32.NewProc("IsZoomed").Call(hwnd)
	iconic, _, _ := winUser32.NewProc("IsIconic").Call(hwnd)
	var r [4]int32
	if zoomed == 0 && iconic == 0 {
		winUser32.NewProc("GetWindowRect").Call(hwnd, uintptr(unsafe.Pointer(&r)))
	} else {
		// rcNormalPosition vem em coordenadas da área de trabalho: passa-as para as do ecrã
		mi, ok := monitorOf(hwnd)
		if !ok {
			return
		}
		dx, dy := mi.Work[0]-mi.Monitor[0], mi.Work[1]-mi.Monitor[1]
		r = [4]int32{wp.Normal[0] + dx, wp.Normal[1] + dy, wp.Normal[2] + dx, wp.Normal[3] + dy}
	}
	saveWinState(cfg, dir, winState{
		X: int(r[0]), Y: int(r[1]), W: int(r[2] - r[0]), H: int(r[3] - r[1]),
		Max: zoomed != 0 || (iconic != 0 && wp.Flags&2 != 0), // WPF_RESTORETOMAXIMIZED
	})
}

func subclassWindow(hwnd uintptr, cfg Config, dir string, maximize bool) {
	call := winUser32.NewProc("CallWindowProcW")
	custom, remember := cfg.CustomTitlebar(), cfg.Remember()
	var old uintptr
	proc := syscall.NewCallback(func(h, msg, wp, lp uintptr) uintptr {
		switch msg {
		case 0x0018: // WM_SHOWWINDOW
			if wp == 0 {
				break
			}
			// o Windows repõe WS_CAPTION ao criar a janela: o estilo entra mesmo antes de ela aparecer
			if custom {
				setCustomStyle(h, cfg.BackgroundColor)
			}
			if maximize {
				maximize = false
				winUser32.NewProc("PostMessageW").Call(h, 0x0112, 0xF030, 0) // WM_SYSCOMMAND, SC_MAXIMIZE
			}
		case 0x0010, 0x0016, 0x0232: // WM_CLOSE (antes de a destruir), WM_ENDSESSION, WM_EXITSIZEMOVE
			if remember {
				rememberWindow(h, cfg, dir)
			}
		}
		r, _, _ := call.Call(old, h, msg, wp, lp)
		if msg == 0x0024 && custom { // WM_GETMINMAXINFO
			fitWorkArea(h, lp)
		}
		return r
	})
	old, _, _ = winUser32.NewProc("SetWindowLongPtrW").Call(hwnd, ^uintptr(3), proc) // GWLP_WNDPROC (-4)
}

type createStruct struct {
	Params, Instance, Menu, Parent uintptr
	Cy, Cx, Y, X                   int32
}

// Um gancho CBT apanha a janela do go-webview2 no momento em que nasce: aí ainda se pode mudar o tamanho e
// a posição, e pôr o subclassWindow antes de ser mostrada (nada pisca nem salta).
// A função devolvida tira o gancho e confirma o estilo.
func hookWindow(cfg Config, dir string) func(hwnd uintptr) {
	saved, restore := loadWinState(cfg, dir)
	className := winUser32.NewProc("GetClassNameW")
	next := winUser32.NewProc("CallNextHookEx")
	var hook uintptr
	done := false
	proc := syscall.NewCallback(func(code, wp, lp uintptr) uintptr {
		if code == 3 && !done { // HCBT_CREATEWND
			var name [16]uint16
			className.Call(wp, uintptr(unsafe.Pointer(&name[0])), uintptr(len(name)))
			if syscall.UTF16ToString(name[:]) == "webview" {
				done = true
				if restore {
					// o topo tem de cair num monitor, senão ficava perdida (ecrã que já não está ligado)
					top := [4]int32{int32(saved.X) + 40, int32(saved.Y), int32(saved.X+saved.W) - 40, int32(saved.Y) + 40}
					if mon, _, _ := winUser32.NewProc("MonitorFromRect").Call(uintptr(unsafe.Pointer(&top)), 0); mon != 0 {
						cs := *(**createStruct)(unsafe.Pointer(lp)) // CBT_CREATEWNDW.lpcs
						cs.X, cs.Y, cs.Cx, cs.Cy = int32(saved.X), int32(saved.Y), int32(saved.W), int32(saved.H)
					}
				}
				subclassWindow(wp, cfg, dir, restore && saved.Max)
			}
		}
		r, _, _ := next.Call(hook, code, wp, lp)
		return r
	})
	thread, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetCurrentThreadId").Call()
	hook, _, _ = winUser32.NewProc("SetWindowsHookExW").Call(5, proc, 0, thread) // WH_CBT
	return func(hwnd uintptr) {
		if hook != 0 {
			winUser32.NewProc("UnhookWindowsHookEx").Call(hook)
		}
		if !done {
			subclassWindow(hwnd, cfg, dir, false)
		}
		if cfg.CustomTitlebar() {
			setCustomStyle(hwnd, cfg.BackgroundColor)
		}
	}
}

// O ícone do .exe (recurso 1, feito do icon.png) também na janela e na barra de tarefas.
func setWindowIcon(hwnd uintptr) {
	module, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetModuleHandleW").Call(0)
	for _, k := range [][2]uintptr{{1, 11}, {0, 49}} { // ICON_BIG com SM_CXICON; ICON_SMALL com SM_CXSMICON
		size, _, _ := winUser32.NewProc("GetSystemMetrics").Call(k[1])
		icon, _, _ := winUser32.NewProc("LoadImageW").Call(module, 1, 1, size, size, 0) // IMAGE_ICON
		if icon != 0 {
			winUser32.NewProc("SendMessageW").Call(hwnd, 0x0080, k[0], icon) // WM_SETICON
		}
	}
}

// ───────────────────────── instância única ─────────────────────────
// Um mutex com nome diz se a app já está aberta; a janela dela leva uma propriedade com o mesmo nome.

var instanceProp *uint16

// false = já está aberta (e a janela dela veio para a frente).
func claimInstance(name string) bool {
	p, _ := syscall.UTF16PtrFromString(name)
	kernel32 := syscall.NewLazyDLL("kernel32.dll")
	createMutex := kernel32.NewProc("CreateMutexW")
	var found uintptr
	enum := syscall.NewCallback(func(h, _ uintptr) uintptr {
		if v, _, _ := winUser32.NewProc("GetPropW").Call(h, uintptr(unsafe.Pointer(p))); v != 0 {
			found = h
			return 0
		}
		return 1
	})
	for i := 0; i < 50; i++ { // a outra pode ainda estar a abrir, ou a acabar de fechar
		mutex, _, err := createMutex.Call(0, 0, uintptr(unsafe.Pointer(p)))
		if err != syscall.ERROR_ALREADY_EXISTS {
			instanceProp = p
			return true
		}
		kernel32.NewProc("CloseHandle").Call(mutex)
		winUser32.NewProc("EnumWindows").Call(enum, 0)
		if found != 0 {
			if iconic, _, _ := winUser32.NewProc("IsIconic").Call(found); iconic != 0 {
				winUser32.NewProc("ShowWindow").Call(found, 9) // SW_RESTORE
			}
			winUser32.NewProc("SetForegroundWindow").Call(found)
			return false
		}
		time.Sleep(100 * time.Millisecond)
	}
	return false
}

func markInstance(hwnd uintptr) {
	if instanceProp != nil {
		winUser32.NewProc("SetPropW").Call(hwnd, uintptr(unsafe.Pointer(instanceProp)), 1)
	}
}

// Corre na thread da janela (ver windowRun).
func windowOp(op string) {
	hwnd := mainHwnd
	show := winUser32.NewProc("ShowWindow")
	switch op {
	case "minimize":
		show.Call(hwnd, 6) // SW_MINIMIZE
	case "maximize":
		if appCfg.Fullscreen {
			return
		}
		if zoomed, _, _ := winUser32.NewProc("IsZoomed").Call(hwnd); zoomed != 0 {
			show.Call(hwnd, 9) // SW_RESTORE
		} else {
			show.Call(hwnd, 3) // SW_MAXIMIZE
		}
	case "close":
		winUser32.NewProc("PostMessageW").Call(hwnd, 0x0010, 0, 0) // WM_CLOSE
	case "drag":
		if appCfg.Fullscreen {
			return
		}
		button := uintptr(1) // VK_LBUTTON
		if swapped, _, _ := winUser32.NewProc("GetSystemMetrics").Call(23); swapped != 0 {
			button = 2 // rato para canhotos: o botão principal é o direito físico
		}
		// só com o botão ainda premido, senão a janela ficava colada ao rato
		if state, _, _ := winUser32.NewProc("GetAsyncKeyState").Call(button); state&0x8000 == 0 {
			return
		}
		var pt [2]int32
		winUser32.NewProc("GetCursorPos").Call(uintptr(unsafe.Pointer(&pt)))
		winUser32.NewProc("ReleaseCapture").Call()
		// DefWindowProc e não SendMessage: o go-webview2 tirava o foco do teclado à página neste clique
		lparam := uintptr(uint16(pt[0])) | uintptr(uint16(pt[1]))<<16
		winUser32.NewProc("DefWindowProcW").Call(hwnd, 0x00A1, 2, lparam) // WM_NCLBUTTONDOWN, HTCAPTION
	}
}

// ───────────────────────── cofre: DPAPI ─────────────────────────
// Só o mesmo utilizador do Windows decifra; o ID da app entra como "entropia" adicional.

type dpapiBlob struct {
	cbData uint32
	pbData *byte
}

func dpapi(proc string, in []byte) ([]byte, error) {
	if len(in) == 0 {
		return nil, errors.New("vazio")
	}
	crypt32 := syscall.NewLazyDLL("crypt32.dll")
	kernel32 := syscall.NewLazyDLL("kernel32.dll")
	entropy := []byte("appbuilder:" + appCfg.ID)
	inB := dpapiBlob{uint32(len(in)), &in[0]}
	ent := dpapiBlob{uint32(len(entropy)), &entropy[0]}
	var out dpapiBlob
	const uiForbidden = 0x1
	r, _, err := crypt32.NewProc(proc).Call(
		uintptr(unsafe.Pointer(&inB)), 0, uintptr(unsafe.Pointer(&ent)), 0, 0, uiForbidden, uintptr(unsafe.Pointer(&out)))
	if r == 0 {
		return nil, err
	}
	defer kernel32.NewProc("LocalFree").Call(uintptr(unsafe.Pointer(out.pbData)))
	return append([]byte(nil), unsafe.Slice(out.pbData, out.cbData)...), nil
}

func protect(b []byte) ([]byte, error)   { return dpapi("CryptProtectData", b) }
func unprotect(b []byte) ([]byte, error) { return dpapi("CryptUnprotectData", b) }

// ───────────────────────── seletor de ficheiros: GetOpenFileNameW ─────────────────────────

var mainHwnd uintptr

type openFileName struct {
	StructSize    uint32
	Owner         uintptr
	Instance      uintptr
	Filter        *uint16
	CustomFilter  *uint16
	MaxCustFilter uint32
	FilterIndex   uint32
	File          *uint16
	MaxFile       uint32
	FileTitle     *uint16
	MaxFileTitle  uint32
	InitialDir    *uint16
	Title         *uint16
	Flags         uint32
	FileOffset    uint16
	FileExtension uint16
	DefExt        *uint16
	CustData      uintptr
	FnHook        uintptr
	TemplateName  *uint16
	PvReserved    uintptr
	DwReserved    uint32
	FlagsEx       uint32
}

// exts: extensões sem ponto (vazio = todos os ficheiros). Devolve os caminhos escolhidos (vazio se cancelar).
func chooseFiles(exts []string, multiple bool) ([]string, error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	var filter []uint16
	add := func(s string) {
		u, _ := syscall.UTF16FromString(s) // inclui o \0 final
		filter = append(filter, u...)
	}
	if len(exts) > 0 {
		pats := make([]string, len(exts))
		for i, e := range exts {
			pats[i] = "*." + e
		}
		add("Ficheiros permitidos")
		add(strings.Join(pats, ";"))
	}
	add("Todos os ficheiros")
	add("*.*")
	filter = append(filter, 0) // \0\0 final

	const (
		ofnAllowMultiSelect = 0x00000200
		ofnPathMustExist    = 0x00000800
		ofnFileMustExist    = 0x00001000
		ofnHideReadOnly     = 0x00000004
		ofnNoChangeDir      = 0x00000008
		ofnExplorer         = 0x00080000
	)
	buf := make([]uint16, 65536)
	ofn := openFileName{
		Owner:  mainHwnd,
		Filter: &filter[0],
		File:   &buf[0],
		MaxFile: uint32(len(buf)),
		Flags:  ofnExplorer | ofnPathMustExist | ofnFileMustExist | ofnHideReadOnly | ofnNoChangeDir,
	}
	ofn.StructSize = uint32(unsafe.Sizeof(ofn))
	if multiple {
		ofn.Flags |= ofnAllowMultiSelect
	}
	comdlg32 := syscall.NewLazyDLL("comdlg32.dll")
	r, _, _ := comdlg32.NewProc("GetOpenFileNameW").Call(uintptr(unsafe.Pointer(&ofn)))
	if r == 0 {
		if code, _, _ := comdlg32.NewProc("CommDlgExtendedError").Call(); code != 0 {
			return nil, errors.New("não foi possível abrir o seletor de ficheiros")
		}
		return nil, nil // cancelado
	}
	// "dir\0f1\0f2\0\0" (vários) ou "caminho completo\0\0" (um)
	var parts []string
	start := 0
	for i := 0; i < len(buf); i++ {
		if buf[i] == 0 {
			if i == start {
				break
			}
			parts = append(parts, syscall.UTF16ToString(buf[start:i]))
			start = i + 1
		}
	}
	if len(parts) <= 1 {
		return parts, nil
	}
	out := make([]string, 0, len(parts)-1)
	for _, f := range parts[1:] {
		out = append(out, filepath.Join(parts[0], f))
	}
	return out, nil
}

// ───────────────────────── área de transferência, ecrã ligado, aparelho ─────────────────────────

const cfUnicodeText = 13

func clipboardGet() (string, error) {
	user32 := syscall.NewLazyDLL("user32.dll")
	kernel32 := syscall.NewLazyDLL("kernel32.dll")
	opened := false
	for i := 0; i < 10 && !opened; i++ { // outra app pode ter a área de transferência aberta por instantes
		r, _, _ := user32.NewProc("OpenClipboard").Call(mainHwnd)
		opened = r != 0
		if !opened {
			time.Sleep(20 * time.Millisecond)
		}
	}
	if !opened {
		return "", errors.New("a área de transferência está ocupada")
	}
	defer user32.NewProc("CloseClipboard").Call()
	h, _, _ := user32.NewProc("GetClipboardData").Call(cfUnicodeText)
	if h == 0 {
		return "", nil
	}
	p, _, _ := kernel32.NewProc("GlobalLock").Call(h)
	if p == 0 {
		return "", errors.New("não consegui ler a área de transferência")
	}
	defer kernel32.NewProc("GlobalUnlock").Call(h)
	var u []uint16
	for i := uintptr(0); ; i += 2 {
		c := *(*uint16)(unsafe.Pointer(p + i))
		if c == 0 {
			break
		}
		u = append(u, c)
	}
	return syscall.UTF16ToString(u), nil
}

func clipboardSet(text string) error {
	user32 := syscall.NewLazyDLL("user32.dll")
	kernel32 := syscall.NewLazyDLL("kernel32.dll")
	u, err := syscall.UTF16FromString(text)
	if err != nil {
		return errors.New("o texto não pode ter caracteres nulos")
	}
	size := uintptr(len(u) * 2)
	h, _, _ := kernel32.NewProc("GlobalAlloc").Call(0x0002, size) // GMEM_MOVEABLE
	if h == 0 {
		return errors.New("sem memória")
	}
	p, _, _ := kernel32.NewProc("GlobalLock").Call(h)
	if p == 0 {
		kernel32.NewProc("GlobalFree").Call(h)
		return errors.New("sem memória")
	}
	copy(unsafe.Slice((*uint16)(unsafe.Pointer(p)), len(u)), u)
	kernel32.NewProc("GlobalUnlock").Call(h)
	opened := false
	for i := 0; i < 10 && !opened; i++ {
		r, _, _ := user32.NewProc("OpenClipboard").Call(mainHwnd)
		opened = r != 0
		if !opened {
			time.Sleep(20 * time.Millisecond)
		}
	}
	if !opened {
		kernel32.NewProc("GlobalFree").Call(h)
		return errors.New("a área de transferência está ocupada")
	}
	defer user32.NewProc("CloseClipboard").Call()
	user32.NewProc("EmptyClipboard").Call()
	if r, _, _ := user32.NewProc("SetClipboardData").Call(cfUnicodeText, h); r == 0 {
		kernel32.NewProc("GlobalFree").Call(h)
		return errors.New("não consegui escrever na área de transferência")
	}
	return nil // o sistema passa a ser dono da memória
}

// SetThreadExecutionState vale só para a thread que o chama: uma goroutine presa a uma thread guarda-o até ao fim.
var (
	wakeMu sync.Mutex
	wakeCh chan struct{}
)

func wakeSet(on bool) error {
	wakeMu.Lock()
	defer wakeMu.Unlock()
	if !on {
		if wakeCh != nil {
			close(wakeCh)
			wakeCh = nil
		}
		return nil
	}
	if wakeCh != nil {
		return nil
	}
	ch := make(chan struct{})
	ready := make(chan error, 1)
	go func() {
		runtime.LockOSThread()
		proc := syscall.NewLazyDLL("kernel32.dll").NewProc("SetThreadExecutionState")
		const esContinuous, esSystem, esDisplay = 0x80000000, 0x1, 0x2
		if r, _, e := proc.Call(esContinuous | esSystem | esDisplay); r == 0 {
			ready <- e
			return
		}
		ready <- nil
		<-ch
		proc.Call(esContinuous)
	}()
	if err := <-ready; err != nil {
		return err
	}
	wakeCh = ch
	return nil
}

func batteryInfo() (float64, bool, bool) {
	var st struct {
		ACLineStatus        byte
		BatteryFlag         byte
		BatteryLifePercent  byte
		SystemStatusFlag    byte
		BatteryLifeTime     uint32
		BatteryFullLifeTime uint32
	}
	r, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetSystemPowerStatus").Call(uintptr(unsafe.Pointer(&st)))
	if r == 0 || st.BatteryFlag&128 != 0 || st.BatteryFlag == 255 || st.BatteryLifePercent > 100 {
		return 0, false, false
	}
	return float64(st.BatteryLifePercent) / 100, st.ACLineStatus == 1, true
}

func osInfo() (string, string, string) {
	var v struct {
		size           uint32
		major, minor   uint32
		build, plat    uint32
		csd            [128]uint16
	}
	v.size = uint32(unsafe.Sizeof(v))
	ver := ""
	if r, _, _ := syscall.NewLazyDLL("ntdll.dll").NewProc("RtlGetVersion").Call(uintptr(unsafe.Pointer(&v))); r == 0 {
		ver = fmt.Sprintf("%d.%d.%d", v.major, v.minor, v.build)
	}
	return "Windows", ver, ""
}

// «Guardar como»: devolve o caminho escolhido (vazio se cancelar).
func chooseSave(name string) (string, error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	ext := strings.TrimPrefix(filepath.Ext(name), ".")
	var filter []uint16
	add := func(s string) {
		u, _ := syscall.UTF16FromString(s)
		filter = append(filter, u...)
	}
	if ext != "" {
		add("Ficheiros ." + ext)
		add("*." + ext)
	}
	add("Todos os ficheiros")
	add("*.*")
	filter = append(filter, 0)
	const (
		ofnOverwritePrompt = 0x00000002
		ofnHideReadOnly    = 0x00000004
		ofnNoChangeDir     = 0x00000008
		ofnPathMustExist   = 0x00000800
		ofnExplorer        = 0x00080000
	)
	buf := make([]uint16, 32768)
	nu, _ := syscall.UTF16FromString(name)
	copy(buf, nu)
	ofn := openFileName{
		Owner:   mainHwnd,
		Filter:  &filter[0],
		File:    &buf[0],
		MaxFile: uint32(len(buf)),
		Flags:   ofnExplorer | ofnPathMustExist | ofnOverwritePrompt | ofnHideReadOnly | ofnNoChangeDir,
	}
	if ext != "" {
		de, _ := syscall.UTF16PtrFromString(ext)
		ofn.DefExt = de
	}
	ofn.StructSize = uint32(unsafe.Sizeof(ofn))
	comdlg32 := syscall.NewLazyDLL("comdlg32.dll")
	r, _, _ := comdlg32.NewProc("GetSaveFileNameW").Call(uintptr(unsafe.Pointer(&ofn)))
	if r == 0 {
		if code, _, _ := comdlg32.NewProc("CommDlgExtendedError").Call(); code != 0 {
			return "", errors.New("não foi possível abrir o «Guardar como»")
		}
		return "", nil
	}
	return syscall.UTF16ToString(buf), nil
}

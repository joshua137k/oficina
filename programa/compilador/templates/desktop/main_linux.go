//go:build linux

package main

/*
#cgo pkg-config: gtk+-3.0 webkit2gtk-4.0
#cgo LDFLAGS: -ldl
#define _GNU_SOURCE
#include <dlfcn.h>
#include <gtk/gtk.h>
#include <webkit2/webkit2.h>

// 1 = endereço de fora: já foi para o browser do sistema (nav_linux.go)
extern int abDivertNav(char *uri);

// Ligações externas (ver guard.go). As iframes de fora abrem onde estão: só conta a página principal e as janelas novas.
// Num clique, o WebKitGTK só diz que o pedido é da página principal quando chega a resposta: é aí que se cancela.
// A função que o diz existe desde o WebKitGTK 2.40; nos mais antigos fica só a chave da ponte.
static gboolean ab_on_policy(WebKitWebView *v, WebKitPolicyDecision *d, WebKitPolicyDecisionType type, gpointer data) {
	const char *uri = NULL;
	if (type == WEBKIT_POLICY_DECISION_TYPE_NEW_WINDOW_ACTION) { // target="_blank" e window.open
		WebKitNavigationAction *a = webkit_navigation_policy_decision_get_navigation_action(WEBKIT_NAVIGATION_POLICY_DECISION(d));
		uri = webkit_uri_request_get_uri(webkit_navigation_action_get_request(a));
	} else if (type == WEBKIT_POLICY_DECISION_TYPE_RESPONSE) {
		static gboolean (*is_main)(WebKitResponsePolicyDecision *) = NULL;
		if (!is_main) *(void **)&is_main = dlsym(RTLD_DEFAULT, "webkit_response_policy_decision_is_main_frame_main_resource");
		if (is_main && is_main(WEBKIT_RESPONSE_POLICY_DECISION(d)))
			uri = webkit_uri_request_get_uri(webkit_response_policy_decision_get_request(WEBKIT_RESPONSE_POLICY_DECISION(d)));
	}
	if (!uri || !abDivertNav((char *)uri)) return FALSE;
	webkit_policy_decision_ignore(d);
	return TRUE;
}

// O endereço de fora não respondeu: a app fica na página onde estava, em vez de dar lugar a uma página de erro.
static gboolean ab_on_fail(WebKitWebView *v, WebKitLoadEvent e, char *uri, GError *err, gpointer data) {
	if (e == WEBKIT_LOAD_COMMITTED || err->domain == WEBKIT_POLICY_ERROR) return FALSE; // o segundo é o cancelamento acima
	return uri && abDivertNav(uri);
}

static void ab_guard_navigation(void *w) {
	GtkWidget *v = gtk_bin_get_child(GTK_BIN(w));
	if (!v || !WEBKIT_IS_WEB_VIEW(v)) return; // a biblioteca mudou por dentro; a chave da ponte continua a valer
	g_signal_connect(v, "decide-policy", G_CALLBACK(ab_on_policy), NULL);
	g_signal_connect(v, "load-failed", G_CALLBACK(ab_on_fail), NULL);
}

static void ab_fullscreen(void *w) { gtk_window_fullscreen(GTK_WINDOW(w)); }

// "titlebar": "custom". A biblioteca já chamou show, mas o ciclo do GTK ainda não correu: não pisca.
static void ab_frameless(void *w) {
	gtk_widget_hide(GTK_WIDGET(w));
	gtk_window_set_decorated(GTK_WINDOW(w), FALSE);
	gtk_widget_show(GTK_WIDGET(w));
}

static void ab_drag(void *w) {
	GtkWidget *win = GTK_WIDGET(w);
	GdkDevice *pointer = gdk_seat_get_pointer(gdk_display_get_default_seat(gtk_widget_get_display(win)));
	GdkModifierType mask = 0;
	int x = 0, y = 0;
	gdk_window_get_device_position(gtk_widget_get_window(win), pointer, NULL, NULL, &mask);
	if (!(mask & GDK_BUTTON1_MASK)) return; // só com o botão ainda premido
	gdk_device_get_position(pointer, NULL, &x, &y);
	gtk_window_begin_move_drag(GTK_WINDOW(win), 1, x, y, GDK_CURRENT_TIME);
}

static void ab_minimize(void *w) { gtk_window_iconify(GTK_WINDOW(w)); }

static void ab_maximize(void *w) {
	if (gtk_window_is_maximized(GTK_WINDOW(w))) gtk_window_unmaximize(GTK_WINDOW(w));
	else gtk_window_maximize(GTK_WINDOW(w));
}

static void ab_close(void *w) { gtk_window_close(GTK_WINDOW(w)); }

static void ab_present(void *w) {
	gtk_window_deiconify(GTK_WINDOW(w));
	gtk_window_present(GTK_WINDOW(w));
}

// Última posição e tamanho "normais" da janela, para os gravar quando ela fechar.
static int ab_x, ab_y, ab_w, ab_h, ab_max, ab_ready;

static void ab_record(GtkWidget *win) {
	GdkMonitor *m = gdk_display_get_monitor_at_window(gtk_widget_get_display(win), gtk_widget_get_window(win));
	GdkRectangle area;
	int w = 0, h = 0;
	gdk_monitor_get_workarea(m, &area);
	gtk_window_get_size(GTK_WINDOW(win), &w, &h);
	// ao maximizar, o tamanho grande pode chegar antes do aviso de estado: o que enche o ecrã não conta
	if (!ab_max && !(w >= area.width && h >= area.height - 60)) {
		ab_w = w;
		ab_h = h;
		gtk_window_get_position(GTK_WINDOW(win), &ab_x, &ab_y);
	}
}

// Os avisos do primeiro show chegam atrasados e tapavam o que o ab_restore repôs: ignoram-se no arranque.
static gboolean ab_on_ready(gpointer data) {
	ab_ready = 1;
	return G_SOURCE_REMOVE;
}

static gboolean ab_on_configure(GtkWidget *win, GdkEvent *e, gpointer data) {
	if (ab_ready) ab_record(win);
	return FALSE;
}

static gboolean ab_on_delete(GtkWidget *win, GdkEvent *e, gpointer data) {
	ab_record(win); // ao fechar, lê a janela como está
	return FALSE;
}

static gboolean ab_on_state(GtkWidget *win, GdkEventWindowState *e, gpointer data) {
	if (!(e->new_window_state & GDK_WINDOW_STATE_ICONIFIED))
		ab_max = (e->new_window_state & GDK_WINDOW_STATE_MAXIMIZED) != 0;
	return FALSE;
}

static void ab_watch(void *w) {
	g_signal_connect(w, "configure-event", G_CALLBACK(ab_on_configure), NULL);
	g_signal_connect(w, "window-state-event", G_CALLBACK(ab_on_state), NULL);
	g_signal_connect(w, "delete-event", G_CALLBACK(ab_on_delete), NULL);
	g_timeout_add(700, ab_on_ready, NULL);
}

static void ab_restore(void *w, int x, int y, int width, int height, int max) {
	GtkWidget *win = GTK_WIDGET(w);
	GdkRectangle area;
	int px = x + width / 2, py = y + 20;
	gtk_widget_hide(win); // ainda não apareceu: o ciclo do GTK não correu
	gdk_monitor_get_geometry(gdk_display_get_monitor_at_point(gtk_widget_get_display(win), px, py), &area);
	// se o sítio gravado já não existe (ecrã desligado), o gestor de janelas escolhe
	if (px >= area.x && px < area.x + area.width && py >= area.y && py < area.y + area.height)
		gtk_window_move(GTK_WINDOW(win), x, y);
	gtk_window_resize(GTK_WINDOW(win), width, height);
	ab_x = x; ab_y = y; ab_w = width; ab_h = height; ab_max = max;
	gtk_widget_show(win);
	if (max) gtk_window_maximize(GTK_WINDOW(win)); // depois do show: antes, o pedido perde-se
}

static void ab_geometry(int *x, int *y, int *w, int *h, int *max) {
	*x = ab_x; *y = ab_y; *w = ab_w; *h = ab_h; *max = ab_max;
}
*/
import "C"

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	webview "github.com/webview/webview_go"
)

func showError(msg string) {
	fmt.Fprintln(os.Stderr, msg)
	_ = exec.Command("notify-send", "Erro", msg).Run()
}

func openURL(u string) error {
	return exec.Command("xdg-open", u).Start()
}

func runWindow(cfg Config, dataDir, url string, ota *Ota) {
	// WebKitGTK guarda os dados em XDG_DATA_HOME/XDG_CACHE_HOME: isolamos por app.
	os.Setenv("XDG_DATA_HOME", dataDir)
	os.Setenv("XDG_CACHE_HOME", filepath.Join(dataDir, "cache"))
	w := webview.New(false)
	if w == nil {
		fatalf("Não foi possível iniciar o WebKitGTK.")
	}
	defer w.Destroy()
	w.SetTitle(cfg.Name)
	w.SetSize(cfg.W(), cfg.H(), webview.HintNone)
	mainWindow = w.Window()
	setupBridge(w, "linux", ota)
	C.ab_guard_navigation(w.Window())
	if cfg.Fullscreen {
		C.ab_fullscreen(w.Window())
	} else if cfg.CustomTitlebar() {
		C.ab_frameless(w.Window())
	}
	if cfg.Remember() {
		C.ab_watch(w.Window())
		if s, ok := loadWinState(cfg, dataDir); ok {
			max := C.int(0)
			if s.Max {
				max = 1
			}
			C.ab_restore(w.Window(), C.int(s.X), C.int(s.Y), C.int(s.W), C.int(s.H), max)
		}
	}
	if instanceListener != nil {
		// cada ligação é uma segunda abertura da app: esta janela vem para a frente
		go func() {
			for {
				c, err := instanceListener.Accept()
				if err != nil {
					return
				}
				c.Close()
				w.Dispatch(func() { C.ab_present(mainWindow) })
			}
		}()
	}
	w.Navigate(url)
	w.Run()
	if instanceListener != nil {
		instanceListener.Close() // uma abertura a seguir já não encontra esta
	}
	if cfg.Remember() {
		var x, y, width, height, max C.int
		C.ab_geometry(&x, &y, &width, &height, &max)
		if width > 0 {
			saveWinState(cfg, dataDir, winState{X: int(x), Y: int(y), W: int(width), H: int(height), Max: max != 0})
		}
	}
}

var mainWindow unsafe.Pointer

// ───────────────────────── instância única ─────────────────────────
// Um socket "abstrato" (sem ficheiro, desaparece com o processo) serve de trinco e de campainha.

var instanceListener net.Listener

// false = já está aberta (e foi avisada para vir para a frente).
func claimInstance(name string) bool {
	addr := fmt.Sprintf("@%s-%d", name, os.Getuid())
	for i := 0; i < 50; i++ {
		l, err := net.Listen("unix", addr)
		if err == nil {
			instanceListener = l
			return true
		}
		if !errors.Is(err, syscall.EADDRINUSE) {
			return true // não deu para saber: abre na mesma
		}
		if c, err := net.Dial("unix", addr); err == nil {
			c.Close()
			return false
		}
		time.Sleep(100 * time.Millisecond)
	}
	return false
}

func presentWindow() { C.ab_present(mainWindow) }

// Corre na thread da janela (ver windowRun).
func windowOp(op string) {
	switch op {
	case "drag":
		if !appCfg.Fullscreen {
			C.ab_drag(mainWindow)
		}
	case "minimize":
		C.ab_minimize(mainWindow)
	case "maximize":
		if !appCfg.Fullscreen {
			C.ab_maximize(mainWindow)
		}
	case "close":
		C.ab_close(mainWindow)
	}
}

// ───────────────────────── cofre: AES-256-GCM ─────────────────────────
// A chave mestra fica no cofre do sistema (libsecret, via secret-tool) quando existe; senão, num
// ficheiro só do utilizador (secure.key, 0600). Esse caso é mais fraco: quem lê a pasta da app lê os segredos.

func masterKey() ([]byte, error) {
	if out, err := exec.Command("secret-tool", "lookup", "app", appCfg.ID, "role", "masterkey").Output(); err == nil {
		if k, err := hex.DecodeString(strings.TrimSpace(string(out))); err == nil && len(k) == 32 {
			return k, nil
		}
	}
	kf := filepath.Join(dataDirPath, "secure.key")
	if b, err := os.ReadFile(kf); err == nil {
		if k, err := hex.DecodeString(strings.TrimSpace(string(b))); err == nil && len(k) == 32 {
			return k, nil
		}
	}
	if _, err := os.Stat(securePath()); err == nil {
		// já há segredos cifrados e não consegui a chave: criar outra apagava-os
		return nil, errors.New("não consegui obter a chave do cofre (o cofre do sistema está bloqueado?)")
	}
	k := make([]byte, 32)
	if _, err := rand.Read(k); err != nil {
		return nil, err
	}
	enc := hex.EncodeToString(k)
	if path, err := exec.LookPath("secret-tool"); err == nil {
		cmd := exec.Command(path, "store", "--label=AppBuilder "+appCfg.Name, "app", appCfg.ID, "role", "masterkey")
		cmd.Stdin = strings.NewReader(enc)
		if cmd.Run() == nil {
			return k, nil
		}
	}
	return k, os.WriteFile(kf, []byte(enc), 0o600)
}

func protect(b []byte) ([]byte, error) {
	k, err := masterKey()
	if err != nil {
		return nil, err
	}
	blk, err := aes.NewCipher(k)
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(blk)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, g.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return g.Seal(nonce, nonce, b, []byte(appCfg.ID)), nil
}

func unprotect(b []byte) ([]byte, error) {
	k, err := masterKey()
	if err != nil {
		return nil, err
	}
	blk, err := aes.NewCipher(k)
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(blk)
	if err != nil {
		return nil, err
	}
	if len(b) < g.NonceSize() {
		return nil, errors.New("ficheiro do cofre inválido")
	}
	return g.Open(nil, b[:g.NonceSize()], b[g.NonceSize():], []byte(appCfg.ID))
}

// ───────────────────────── seletor de ficheiros: zenity ou kdialog ─────────────────────────

func chooseFiles(exts []string, multiple bool) ([]string, error) {
	if _, err := exec.LookPath("zenity"); err == nil {
		args := []string{"--file-selection", "--separator=\n"}
		if multiple {
			args = append(args, "--multiple")
		}
		if len(exts) > 0 {
			pats := make([]string, len(exts))
			for i, e := range exts {
				pats[i] = "*." + e
			}
			args = append(args, "--file-filter=Ficheiros permitidos | "+strings.Join(pats, " "), "--file-filter=Todos os ficheiros | *")
		}
		return runChooser(exec.Command("zenity", args...))
	}
	if _, err := exec.LookPath("kdialog"); err == nil {
		filter := "*"
		if len(exts) > 0 {
			pats := make([]string, len(exts))
			for i, e := range exts {
				pats[i] = "*." + e
			}
			filter = strings.Join(pats, " ")
		}
		args := []string{"--getopenfilename", ".", filter}
		if multiple {
			args = append(args, "--multiple", "--separate-output")
		}
		return runChooser(exec.Command("kdialog", args...))
	}
	return nil, errors.New("para escolher ficheiros instale o zenity ou o kdialog")
}

func runChooser(cmd *exec.Cmd) ([]string, error) {
	out, err := cmd.Output()
	if err != nil {
		var ee *exec.ExitError
		if errors.As(err, &ee) {
			return nil, nil // cancelado
		}
		return nil, err
	}
	var paths []string
	for _, l := range strings.Split(strings.TrimRight(string(out), "\n"), "\n") {
		if l = strings.TrimSpace(l); l != "" {
			paths = append(paths, l)
		}
	}
	return paths, nil
}

// ───────────────────────── área de transferência, ecrã ligado, aparelho ─────────────────────────

// Usa o que o sistema tiver: wl-clipboard (Wayland), xclip ou xsel (X11). Sem nenhum, o bridge.js cai no navigator.clipboard.
func clipboardGet() (string, error) {
	for _, c := range [][]string{{"wl-paste", "-n"}, {"xclip", "-selection", "clipboard", "-o"}, {"xsel", "-ob"}} {
		if _, err := exec.LookPath(c[0]); err != nil {
			continue
		}
		out, err := exec.Command(c[0], c[1:]...).Output()
		if err != nil {
			continue // por exemplo: área vazia ou sem texto
		}
		return string(out), nil
	}
	return "", errors.New("instale wl-clipboard, xclip ou xsel")
}

func clipboardSet(text string) error {
	for _, c := range [][]string{{"wl-copy"}, {"xclip", "-selection", "clipboard", "-i"}, {"xsel", "-ib"}} {
		if _, err := exec.LookPath(c[0]); err != nil {
			continue
		}
		cmd := exec.Command(c[0], c[1:]...)
		cmd.Stdin = strings.NewReader(text)
		if err := cmd.Run(); err == nil {
			return nil
		}
	}
	return errors.New("instale wl-clipboard, xclip ou xsel")
}

// systemd-inhibit mantém o bloqueio enquanto o processo "sleep infinity" viver.
var (
	wakeMu  sync.Mutex
	wakeCmd *exec.Cmd
)

func wakeSet(on bool) error {
	wakeMu.Lock()
	defer wakeMu.Unlock()
	if !on {
		if wakeCmd != nil {
			_ = wakeCmd.Process.Kill()
			_, _ = wakeCmd.Process.Wait()
			wakeCmd = nil
		}
		return nil
	}
	if wakeCmd != nil {
		return nil
	}
	path, err := exec.LookPath("systemd-inhibit")
	if err != nil {
		return errors.New("o systemd-inhibit não existe neste sistema")
	}
	cmd := exec.Command(path, "--what=idle:sleep", "--who="+appCfg.Name, "--why=A app pediu o ecrã ligado", "--mode=block", "sleep", "infinity")
	if err := cmd.Start(); err != nil {
		return err
	}
	wakeCmd = cmd
	return nil
}

func batteryInfo() (float64, bool, bool) {
	dirs, _ := filepath.Glob("/sys/class/power_supply/BAT*")
	for _, d := range dirs {
		b, err := os.ReadFile(filepath.Join(d, "capacity"))
		if err != nil {
			continue
		}
		var pct int
		if _, err := fmt.Sscanf(strings.TrimSpace(string(b)), "%d", &pct); err != nil || pct < 0 || pct > 100 {
			continue
		}
		st, _ := os.ReadFile(filepath.Join(d, "status"))
		s := strings.TrimSpace(string(st))
		return float64(pct) / 100, s == "Charging" || s == "Full", true
	}
	return 0, false, false
}

func osInfo() (string, string, string) {
	ver := ""
	if b, err := os.ReadFile("/etc/os-release"); err == nil {
		for _, l := range strings.Split(string(b), "\n") {
			if strings.HasPrefix(l, "PRETTY_NAME=") {
				ver = strings.Trim(strings.TrimPrefix(l, "PRETTY_NAME="), "\"")
			}
		}
	}
	model := ""
	if b, err := os.ReadFile("/sys/devices/virtual/dmi/id/product_name"); err == nil {
		model = strings.TrimSpace(string(b))
	}
	return "Linux", ver, model
}

// «Guardar como»: zenity ou kdialog. Devolve o caminho escolhido (vazio se cancelar).
func chooseSave(name string) (string, error) {
	if _, err := exec.LookPath("zenity"); err == nil {
		p, err := runChooser(exec.Command("zenity", "--file-selection", "--save", "--confirm-overwrite", "--filename="+name))
		if err != nil || len(p) == 0 {
			return "", err
		}
		return p[0], nil
	}
	if _, err := exec.LookPath("kdialog"); err == nil {
		p, err := runChooser(exec.Command("kdialog", "--getsavefilename", name))
		if err != nil || len(p) == 0 {
			return "", err
		}
		return p[0], nil
	}
	return "", errors.New("para o «Guardar como» instale o zenity ou o kdialog")
}

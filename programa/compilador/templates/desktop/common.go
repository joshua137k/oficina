package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha1"
	"crypto/tls"
	"embed"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

//go:embed all:www
var wwwFS embed.FS

//go:embed app.json
var appJSON []byte

type Config struct {
	Name    string `json:"name"`
	ID      string `json:"id"`
	Version string `json:"version"`
	OTA          bool   `json:"ota"`
	UpdateURL    string `json:"update_url"`
	UpdatePubkey string `json:"update_pubkey"`
	BundleID     string `json:"bundle_id"`
	BundleTS     int64  `json:"bundle_ts"`
	ShellAPI     int    `json:"shell_api"`
	Fullscreen   bool   `json:"fullscreen"`
	Permissions  []string `json:"permissions"`
	Native       []string `json:"native"` // módulos nativos (pasta nativo/ do projeto), precisam de "native" em permissions
	Titlebar        string `json:"titlebar"` // "custom": a página desenha a barra de título (só Windows e Linux)
	BackgroundColor string `json:"background_color"`
	SingleInstance  *bool  `json:"single_instance"` // nil = true
	RememberWindow  *bool  `json:"remember_window"` // nil = true
	PreviousNames   []string `json:"previous_names"` // nomes que a app já teve, para trazer os dados (ver datadir.go)
	Window  struct {
		Width  int `json:"width"`
		Height int `json:"height"`
	} `json:"window"`
}

func (c Config) CustomTitlebar() bool { return c.Titlebar == "custom" }

func (c Config) OneInstance() bool { return c.SingleInstance == nil || *c.SingleInstance }

func (c Config) Remember() bool {
	return !c.Fullscreen && (c.RememberWindow == nil || *c.RememberWindow)
}

// Tamanho e posição da janela, para abrir como da última vez (window.json na pasta de dados).
type winState struct {
	X    int  `json:"x"`
	Y    int  `json:"y"`
	W    int  `json:"w"`
	H    int  `json:"h"`
	Max  bool `json:"max"`
	AppW int  `json:"app_w"` // tamanho no app.json quando foi gravado
	AppH int  `json:"app_h"`
}

func loadWinState(cfg Config, dir string) (winState, bool) {
	var s winState
	b, err := os.ReadFile(filepath.Join(dir, "window.json"))
	// se o tamanho no app.json mudou entretanto, vale o novo
	if err != nil || json.Unmarshal(b, &s) != nil || !cfg.Remember() || s.AppW != cfg.W() || s.AppH != cfg.H() || s.W < 200 || s.H < 150 {
		return winState{}, false
	}
	return s, true
}

func saveWinState(cfg Config, dir string, s winState) {
	s.AppW, s.AppH = cfg.W(), cfg.H()
	if b, err := json.Marshal(s); err == nil {
		_ = os.WriteFile(filepath.Join(dir, "window.json"), b, 0o600)
	}
}

// Nome da instância única: o ID da app e a pasta de dados (uma cópia com dados à parte, de teste, conta como outra).
func instanceName(cfg Config, dir string) string {
	h := fnv.New64a()
	h.Write([]byte(cfg.ID + "|" + dir))
	return fmt.Sprintf("appbuilder-%x", h.Sum64())
}

func (c Config) W() int {
	if c.Window.Width > 0 {
		return c.Window.Width
	}
	return 1100
}

func (c Config) H() int {
	if c.Window.Height > 0 {
		return c.Window.Height
	}
	return 760
}

func fatalf(format string, a ...any) {
	showError(fmt.Sprintf(format, a...))
	os.Exit(1)
}

var unsafeName = regexp.MustCompile(`[^A-Za-z0-9._ -]+`)

func safeName(s string) string {
	s = strings.TrimSpace(unsafeName.ReplaceAllString(s, "_"))
	if s == "" {
		return "App"
	}
	return s
}

// Serve os ativos embutidos em http://127.0.0.1:<porta>/ (contexto seguro).
// A porta deriva do ID da app, para o origin (e logo o localStorage/IndexedDB)
// ser estável entre execuções.
func startServer(cfg Config, ota *Ota) string {
	for ext, typ := range map[string]string{
		".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
		".css": "text/css; charset=utf-8", ".wasm": "application/wasm",
		".json": "application/json", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json",
	} {
		_ = mime.AddExtensionType(ext, typ)
	}
	sub, err := fs.Sub(wwwFS, "www")
	if err != nil {
		fatalf("assets: %v", err)
	}
	embedded := http.FileServer(http.FS(sub))
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		if strings.HasPrefix(r.URL.Path, "/__ab_file/") {
			serveNativeFile(w, r)
			return
		}
		if root, ok := ota.Active(); ok {
			p := path.Clean("/" + r.URL.Path)
			if p == "/" {
				p = "/index.html"
			}
			f := filepath.Join(root, filepath.FromSlash(p))
			if st, err := os.Stat(f); err == nil && !st.IsDir() {
				if fh, err := os.Open(f); err == nil {
					defer fh.Close()
					http.ServeContent(w, r, st.Name(), st.ModTime(), fh)
					return
				}
			}
		}
		embedded.ServeHTTP(w, r)
	})
	base := basePort(cfg.ID)
	for i := 0; i < portTries; i++ {
		ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", base+i))
		if err != nil {
			continue
		}
		go http.Serve(ln, h)
		return fmt.Sprintf("http://127.0.0.1:%d/", base+i)
	}
	fatalf("não foi possível abrir uma porta local")
	return ""
}

func saveFile(name, b64 string) (string, error) {
	data, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return "", err
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	dir := filepath.Join(home, "Downloads")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	path, err := uniqueDownload(dir, name)
	if err != nil {
		return "", err
	}
	return path, os.WriteFile(path, data, 0o644)
}

// Caminho livre dentro de dir para o ficheiro name ("a.zip", "a (1).zip", ...).
func uniqueDownload(dir, name string) (string, error) {
	name = safeName(filepath.Base(name))
	ext := filepath.Ext(name)
	stem := strings.TrimSuffix(name, ext)
	path := filepath.Join(dir, name)
	for i := 1; i < 10000; i++ {
		if _, err := os.Stat(path); os.IsNotExist(err) {
			return path, nil
		}
		path = filepath.Join(dir, fmt.Sprintf("%s (%d)%s", stem, i, ext))
	}
	return "", errors.New("demasiados ficheiros com o mesmo nome")
}

var dataDirPath string

// Configuração da app em execução (para o User-Agent do fetch nativo e a chave do cofre).
var appCfg Config

func mkdirAll(p string) error { return os.MkdirAll(p, 0o755) }

type errString string

func (e errString) Error() string { return string(e) }

type binder interface {
	Init(js string)
	Eval(js string)
	Dispatch(f func())
	Bind(name string, f interface{}) error
}

// Liga a ponte nativa (window.NativeDesktop) à WebView.
func setupBridge(w binder, platform string, ota *Ota) {
	g := newGuard(w, appOrigin)
	w = g // daqui para a frente, tudo o que se liga ou se envia passa pela guarda (guard.go)
	w.Init(`(function(K){window.__NATIVE_PLATFORM__="` + platform + `";` +
		`window.NativeDesktop={` +
		`notify:function(t,b,o){return window.__native_notify(K,String(t),String(b),String(o||"{}"))},` +
		`saveFile:function(n,b){return window.__native_saveFile(K,String(n),String(b))},` +
		`openExternal:function(u){return window.__native_open(K,String(u))},` +
		`checkUpdate:function(){return window.__native_check(K)},` +
		`sql:function(n,q,p){return window.__native_sql(K,String(n),String(q),String(p))},` +
		`http:function(i,p){return window.__native_http(K,String(i),String(p))},` +
		`pickFile:function(i,p){return window.__native_pick(K,String(i),String(p))},` +
		`cancel:function(i){return window.__native_cancel(K,String(i))},` +
		`fs:function(o,p,a){return window.__native_fs(K,String(o),String(p),String(a))},` +
		`secure:function(o,k,a){return window.__native_secure(K,String(o),String(k),String(a))},` +
		`download:function(i,p){return window.__native_download(K,String(i),String(p))},` +
		`sys:function(o,a){return window.__native_sys(K,String(o),String(a))},` +
		`saveAs:function(i,p){return window.__native_save(K,String(i),String(p))},` +
		`wsOpen:function(i,p){return window.__native_wsOpen(K,String(i),String(p))},` +
		`wsSend:function(i,p){return window.__native_wsSend(K,String(i),String(p))},` +
		`wsClose:function(i,p){return window.__native_wsClose(K,String(i),String(p))},` +
		`netOpen:function(i,p){return window.__native_netOpen(K,String(i),String(p))},` +
		`netSend:function(i,p){return window.__native_netSend(K,String(i),String(p))},` +
		`netClose:function(i,p){return window.__native_netClose(K,String(i),String(p))},` +
		`nativeOpen:function(i,p){return window.__native_nativeOpen(K,String(i),String(p))},` +
		`nativeCall:function(i,p){return window.__native_nativeCall(K,String(i),String(p))},` +
		`nativeCancel:function(i,p){return window.__native_nativeCancel(K,String(i),String(p))},` +
		`nativeStop:function(i,p){return window.__native_nativeStop(K,String(i),String(p))}}})("` + g.key + `");`)
	noteBinder, noteOta = w, ota
	w.Bind("__native_notify", sendNote)
	check := func() {
		ok, err := ota.Check()
		if err != nil {
			fmt.Fprintln(os.Stderr, "ota:", err)
			return
		}
		if ok {
			w.Dispatch(func() { w.Eval(`window.dispatchEvent(new CustomEvent("appbridge:update"))`) })
		}
	}
	w.Bind("__native_check", func() { go check() })
	go check()
	w.Bind("__native_sql", func(name, q, p string) string { return sqlRun(name, q, p) })
	w.Bind("__native_saveFile", saveFile)
	// fetch e pickFile são assíncronos: devolvem já e o resultado chega por window.__abSettle
	// (uma função ligada que bloqueasse congelaria a janela).
	w.Bind("__native_http", func(id, p string) {
		go func() {
			rid, out := runHTTP(p)
			if rid == "" {
				rid = id
			}
			settleJS(w, rid, out)
		}()
	})
	w.Bind("__native_pick", func(id, p string) {
		go func() {
			rid, out := runPick(p)
			if rid == "" {
				rid = id
			}
			settleJS(w, rid, out)
		}()
	})
	w.Bind("__native_cancel", func(id string) {
		httpMu.Lock()
		cancel := httpCancel[id]
		httpMu.Unlock()
		if cancel != nil {
			cancel()
		}
	})
	w.Bind("__native_fs", func(op, p, a string) string { return fsRun(op, p, a) })
	w.Bind("__native_secure", func(op, k, a string) string { return secureRun(op, k, a) })
	if appCfg.CustomTitlebar() {
		w.Init(`window.__NATIVE_TITLEBAR__="custom";`)
	}
	w.Bind("__native_sys", func(op, a string) string {
		if op == "window" {
			return windowRun(w, a)
		}
		return sysRun(op, a)
	})
	w.Bind("__native_save", func(id, p string) {
		go func() {
			rid, out := runSave(p)
			if rid == "" {
				rid = id
			}
			settleJS(w, rid, out)
		}()
	})
	w.Bind("__native_wsOpen", func(id, p string) { wsOpen(w, id, p) })
	w.Bind("__native_wsSend", func(id, p string) { wsSend(id, p) })
	w.Bind("__native_wsClose", func(id, p string) { wsClose(id, p) })
	w.Bind("__native_netOpen", func(id, p string) { netOpen(w, id, p) })
	w.Bind("__native_netSend", func(id, p string) string { return netSend(id, p) })
	w.Bind("__native_netClose", func(id, p string) { netClose(id) })
	w.Bind("__native_download", func(id, p string) {
		go func() {
			rid, out := runDownload(w, p)
			if rid == "" {
				rid = id
			}
			settleJS(w, rid, out)
		}()
	})
	w.Bind("__native_open", func(u string) error {
		if !strings.HasPrefix(u, "http://") && !strings.HasPrefix(u, "https://") {
			return fmt.Errorf("só http(s) é permitido")
		}
		return openURL(u)
	})
	setupNative(w)
}

func main() {
	var cfg Config
	if err := json.Unmarshal(appJSON, &cfg); err != nil {
		fatalf("app.json inválido: %v", err)
	}
	appCfg = cfg
	dir, ok := openDataDir(cfg, dataBase(), claimInstance)
	if !ok {
		return // já está aberta: claimInstance trouxe essa janela para a frente
	}
	dataDirPath = dir
	if err := os.MkdirAll(dir, 0o755); err != nil {
		fatalf("dados: %v", err)
	}
	ota := newOta(cfg, dir)
	url := startServer(cfg, ota)
	appOrigin = strings.TrimSuffix(url, "/")
	runWindow(cfg, dir, url, ota)
	nativeShutdown() // fecha os módulos nativos (stdin, 3 s, terminar)
}

// ───────────────────────── fetch nativo (sem CORS) ─────────────────────────

const abHTTPMax = 20 << 20

type abHTTPReq struct {
	ID       string     `json:"id"`
	URL      string     `json:"url"`
	Method   string     `json:"method"`
	Headers  [][]string `json:"headers"`
	Body     string     `json:"body"`
	Redirect string     `json:"redirect"`
	Timeout  int        `json:"timeout"`
}

type abBlob struct {
	data []byte
	at   time.Time
}

var (
	httpMu     sync.Mutex
	httpCancel = map[string]context.CancelFunc{}
	blobMu     sync.Mutex
	blobs      = map[string]abBlob{}
	pickedMu   sync.Mutex
	picked     = map[string]string{}
)

func abToken() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func abErr(msg string) map[string]any { return map[string]any{"error": msg} }

// Entrega o resultado de uma chamada assíncrona ao JavaScript (ver nativeAsync no bridge.js).
func settleJS(w binder, id string, out map[string]any) {
	b, _ := json.Marshal(out)
	idb, _ := json.Marshal(id)
	js := "window.__abSettle&&window.__abSettle(" + string(idb) + "," + string(b) + ")"
	w.Dispatch(func() { w.Eval(js) })
}

func runHTTP(raw string) (string, map[string]any) {
	var q abHTTPReq
	if err := json.Unmarshal([]byte(raw), &q); err != nil {
		return "", abErr(err.Error())
	}
	u, err := url.Parse(q.URL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return q.ID, abErr("só http(s)")
	}
	method := strings.ToUpper(q.Method)
	if method == "" {
		method = "GET"
	}
	var body io.Reader
	if q.Body != "" {
		b, err := base64.StdEncoding.DecodeString(q.Body)
		if err != nil {
			return q.ID, abErr("corpo inválido")
		}
		body = bytes.NewReader(b)
	}
	timeout := time.Duration(q.Timeout) * time.Millisecond
	if timeout <= 0 || timeout > 5*time.Minute {
		timeout = 30 * time.Second
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	httpMu.Lock()
	httpCancel[q.ID] = cancel
	httpMu.Unlock()
	defer func() {
		cancel()
		httpMu.Lock()
		delete(httpCancel, q.ID)
		httpMu.Unlock()
	}()
	req, err := http.NewRequestWithContext(ctx, method, q.URL, body)
	if err != nil {
		return q.ID, abErr(err.Error())
	}
	for _, h := range q.Headers {
		if len(h) != 2 {
			continue
		}
		if strings.EqualFold(h[0], "host") {
			req.Host = h[1]
		} else {
			req.Header.Add(h[0], h[1])
		}
	}
	if req.Header.Get("User-Agent") == "" {
		req.Header.Set("User-Agent", appCfg.Name+"/"+appCfg.Version)
	}
	client := &http.Client{CheckRedirect: func(r *http.Request, via []*http.Request) error {
		switch q.Redirect {
		case "manual":
			return http.ErrUseLastResponse
		case "error":
			return errors.New("redirecionamento recusado")
		}
		if len(via) >= 10 {
			return errors.New("demasiados redirecionamentos")
		}
		return nil
	}}
	resp, err := client.Do(req)
	if err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return q.ID, abErr("tempo esgotado")
		}
		return q.ID, abErr(strings.TrimPrefix(err.Error(), method+" "+q.URL+": "))
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, abHTTPMax+1))
	if err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return q.ID, abErr("tempo esgotado")
		}
		return q.ID, abErr(err.Error())
	}
	if len(data) > abHTTPMax {
		return q.ID, abErr("resposta maior que 20 MB")
	}
	headers := [][]string{}
	for k, vs := range resp.Header {
		for _, v := range vs {
			headers = append(headers, []string{k, v})
		}
	}
	out := map[string]any{
		"status":     resp.StatusCode,
		"statusText": strings.TrimPrefix(resp.Status, fmt.Sprint(resp.StatusCode)+" "),
		"url":        resp.Request.URL.String(),
		"headers":    headers,
	}
	if len(data) > 0 {
		// o corpo vai pelo servidor local (uma só leitura), não por uma string gigante em base64
		tok := abToken()
		blobMu.Lock()
		for k, b := range blobs {
			if time.Since(b.at) > 2*time.Minute {
				delete(blobs, k)
			}
		}
		blobs[tok] = abBlob{data, time.Now()}
		blobMu.Unlock()
		out["bodyUrl"] = "/__ab_file/" + tok
	}
	return q.ID, out
}

// ───────────────────────── seletor de ficheiros ─────────────────────────

// Extensões para os tipos MIME com asterisco e alguns comuns.
var abMimeExts = map[string][]string{
	"image/*":          {"png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"},
	"audio/*":          {"mp3", "wav", "ogg", "flac", "m4a", "aac"},
	"video/*":          {"mp4", "webm", "mkv", "mov", "avi"},
	"text/*":           {"txt", "csv", "md", "html", "css", "js", "json", "xml"},
	"application/pdf":  {"pdf"},
	"application/json": {"json"},
	"text/csv":         {"csv"},
	"text/plain":       {"txt"},
}

// accept do JavaScript (".csv", "image/*"...) -> lista de extensões sem ponto; vazia = todos os ficheiros.
func acceptExts(accept []string) []string {
	seen := map[string]bool{}
	var out []string
	add := func(e string) {
		e = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(e), "."))
		if e != "" && !seen[e] && !strings.ContainsAny(e, "*?/\\ ") {
			seen[e] = true
			out = append(out, e)
		}
	}
	for _, a := range accept {
		a = strings.ToLower(strings.TrimSpace(a))
		if strings.HasPrefix(a, ".") {
			add(a)
		} else if exts, ok := abMimeExts[a]; ok {
			for _, e := range exts {
				add(e)
			}
		} else if strings.HasSuffix(a, "/*") {
			return nil // tipo que não sabemos mapear: não restringir
		}
	}
	return out
}

func runPick(raw string) (string, map[string]any) {
	var q struct {
		ID       string   `json:"id"`
		Accept   []string `json:"accept"`
		Multiple bool     `json:"multiple"`
	}
	if err := json.Unmarshal([]byte(raw), &q); err != nil {
		return "", abErr(err.Error())
	}
	paths, err := chooseFiles(acceptExts(q.Accept), q.Multiple)
	if err != nil {
		return q.ID, abErr(err.Error())
	}
	files := []map[string]any{}
	for _, p := range paths {
		st, err := os.Stat(p)
		if err != nil || st.IsDir() {
			continue
		}
		typ := mime.TypeByExtension(strings.ToLower(filepath.Ext(p)))
		if i := strings.Index(typ, ";"); i >= 0 {
			typ = typ[:i]
		}
		tok := abToken()
		pickedMu.Lock()
		if len(picked) > 200 {
			picked = map[string]string{}
		}
		picked[tok] = p
		pickedMu.Unlock()
		files = append(files, map[string]any{
			"name": filepath.Base(p), "type": typ, "size": st.Size(),
			"modified": st.ModTime().UnixMilli(), "url": "/__ab_file/" + tok,
		})
	}
	return q.ID, map[string]any{"files": files}
}

// /__ab_file/<token>: corpo de um fetch nativo (uma leitura) ou ficheiro escolhido com pickFile.
func serveNativeFile(w http.ResponseWriter, r *http.Request) {
	tok := strings.TrimPrefix(r.URL.Path, "/__ab_file/")
	w.Header().Set("Cache-Control", "no-store")
	blobMu.Lock()
	b, ok := blobs[tok]
	if ok {
		delete(blobs, tok)
	}
	blobMu.Unlock()
	if ok {
		w.Header().Set("Content-Type", "application/octet-stream")
		_, _ = w.Write(b.data)
		return
	}
	pickedMu.Lock()
	p, ok := picked[tok]
	pickedMu.Unlock()
	if !ok {
		http.NotFound(w, r)
		return
	}
	f, err := os.Open(p)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		http.NotFound(w, r)
		return
	}
	http.ServeContent(w, r, st.Name(), st.ModTime(), f)
}

// ───────────────────────── ficheiros privados da app ─────────────────────────

const abFsMax = 20 << 20

var abReserved = map[string]bool{"con": true, "prn": true, "aux": true, "nul": true}

func fsPathFor(p string) (string, error) {
	parts := strings.FieldsFunc(p, func(r rune) bool { return r == '/' || r == '\\' })
	for _, s := range parts {
		low := strings.ToLower(strings.TrimSuffix(s, filepath.Ext(s)))
		if s == "." || s == ".." || strings.ContainsAny(s, ":*?\"<>|\x00") || strings.HasSuffix(s, ".") || strings.HasSuffix(s, " ") ||
			abReserved[low] || ((strings.HasPrefix(low, "com") || strings.HasPrefix(low, "lpt")) && len(low) == 4 && low[3] >= '1' && low[3] <= '9') {
			return "", errors.New("caminho inválido")
		}
	}
	root := filepath.Join(dataDirPath, "files")
	if err := os.MkdirAll(root, 0o755); err != nil {
		return "", err
	}
	return filepath.Join(append([]string{root}, parts...)...), nil
}

// op: write (arg = base64) | read | list | stat | remove. Mesmo contrato do Android. Devolve JSON.
func fsRun(op, p, arg string) string {
	out, err := fsDo(op, p, arg)
	if err != nil {
		out = abErr(err.Error())
	}
	b, _ := json.Marshal(out)
	return string(b)
}

func fsDo(op, p, arg string) (map[string]any, error) {
	f, err := fsPathFor(p)
	if err != nil {
		return nil, err
	}
	root := filepath.Join(dataDirPath, "files")
	switch op {
	case "write":
		data, err := base64.StdEncoding.DecodeString(arg)
		if err != nil {
			return nil, errors.New("conteúdo inválido")
		}
		if len(data) > 50<<20 {
			return nil, errors.New("ficheiro maior que 50 MB")
		}
		if f == root {
			return nil, errors.New("caminho inválido")
		}
		if st, err := os.Stat(f); err == nil && st.IsDir() {
			return nil, errors.New("caminho inválido")
		}
		if err := os.MkdirAll(filepath.Dir(f), 0o755); err != nil {
			return nil, err
		}
		tmp := f + ".ab-tmp"
		if err := os.WriteFile(tmp, data, 0o644); err != nil {
			return nil, err
		}
		if err := os.Rename(tmp, f); err != nil {
			_ = os.Remove(tmp)
			return nil, err
		}
		return map[string]any{"size": len(data)}, nil
	case "read":
		st, err := os.Stat(f)
		if err != nil || st.IsDir() {
			return map[string]any{"exists": false}, nil
		}
		if st.Size() > abFsMax {
			return nil, errors.New("ficheiro maior que 20 MB")
		}
		data, err := os.ReadFile(f)
		if err != nil {
			return nil, err
		}
		return map[string]any{"exists": true, "data": base64.StdEncoding.EncodeToString(data)}, nil
	case "list":
		ents, err := os.ReadDir(f)
		entries := []map[string]any{}
		if err == nil {
			sort.Slice(ents, func(i, j int) bool { return ents[i].Name() < ents[j].Name() })
			for _, e := range ents {
				if strings.HasSuffix(e.Name(), ".ab-tmp") {
					continue
				}
				info, err := e.Info()
				if err != nil {
					continue
				}
				size := int64(0)
				if !e.IsDir() {
					size = info.Size()
				}
				entries = append(entries, map[string]any{"name": e.Name(), "dir": e.IsDir(), "size": size, "modified": info.ModTime().UnixMilli()})
			}
		}
		return map[string]any{"entries": entries}, nil
	case "stat":
		st, err := os.Stat(f)
		if err != nil {
			return map[string]any{"exists": false}, nil
		}
		size := int64(0)
		if !st.IsDir() {
			size = st.Size()
		}
		return map[string]any{"exists": true, "dir": st.IsDir(), "size": size, "modified": st.ModTime().UnixMilli()}, nil
	case "remove":
		if f == root {
			return nil, errors.New("caminho inválido")
		}
		if _, err := os.Stat(f); err != nil {
			return map[string]any{"removed": false}, nil
		}
		if err := os.RemoveAll(f); err != nil {
			return nil, err
		}
		return map[string]any{"removed": true}, nil
	}
	return nil, errors.New("operação desconhecida")
}

// ───────────────────────── cofre ─────────────────────────
// Um só ficheiro, <dados>/secure.bin, com um JSON {chave: valor} cifrado por protect/unprotect
// (DPAPI no Windows; AES-GCM com chave do cofre do sistema no Linux — ver main_*.go).

var secureMu sync.Mutex

func securePath() string { return filepath.Join(dataDirPath, "secure.bin") }

func secureLoad() (map[string]string, error) {
	b, err := os.ReadFile(securePath())
	if os.IsNotExist(err) {
		return map[string]string{}, nil
	}
	if err != nil {
		return nil, err
	}
	plain, err := unprotect(b)
	if err != nil {
		return nil, err
	}
	m := map[string]string{}
	if err := json.Unmarshal(plain, &m); err != nil {
		return nil, err
	}
	return m, nil
}

func secureSave(m map[string]string) error {
	plain, _ := json.Marshal(m)
	enc, err := protect(plain)
	if err != nil {
		return err
	}
	tmp := securePath() + ".tmp"
	if err := os.WriteFile(tmp, enc, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, securePath())
}

// op: set (arg = valor) | get | remove | keys. Devolve JSON.
func secureRun(op, key, arg string) string {
	secureMu.Lock()
	defer secureMu.Unlock()
	out, err := secureDo(op, key, arg)
	if err != nil {
		out = abErr("cofre: " + err.Error())
	}
	b, _ := json.Marshal(out)
	return string(b)
}

func secureDo(op, key, arg string) (map[string]any, error) {
	m, err := secureLoad()
	if err != nil {
		return nil, err
	}
	if op == "keys" {
		ks := []string{}
		for k := range m {
			ks = append(ks, k)
		}
		sort.Strings(ks)
		return map[string]any{"keys": ks}, nil
	}
	if len(key) == 0 || len(key) > 200 {
		return nil, errors.New("nome inválido (1 a 200 caracteres)")
	}
	switch op {
	case "set":
		if len(arg) > 1<<20 {
			return nil, errors.New("valor maior que 1 MB")
		}
		m[key] = arg
		return map[string]any{"ok": true}, secureSave(m)
	case "get":
		v, ok := m[key]
		if !ok {
			return map[string]any{"exists": false}, nil
		}
		return map[string]any{"exists": true, "value": v}, nil
	case "remove":
		delete(m, key)
		return map[string]any{"ok": true}, secureSave(m)
	}
	return nil, errors.New("operação desconhecida")
}

// ───────────────────────── transferência de ficheiros grandes ─────────────────────────

type abDownloadReq struct {
	ID          string     `json:"id"`
	URL         string     `json:"url"`
	Path        string     `json:"path"`
	ToDownloads bool       `json:"toDownloads"`
	Headers     [][]string `json:"headers"`
	Timeout     int        `json:"timeout"`
}

func progressJS(w binder, id string, loaded, total int64) {
	idb, _ := json.Marshal(id)
	js := fmt.Sprintf("window.__abProgress&&window.__abProgress(%s,%d,%d)", string(idb), loaded, total)
	w.Dispatch(func() { w.Eval(js) })
}

// Descarrega para um ficheiro temporário e só no fim o põe no sítio. O timeout é o tempo sem receber dados.
func runDownload(w binder, raw string) (string, map[string]any) {
	var q abDownloadReq
	if err := json.Unmarshal([]byte(raw), &q); err != nil {
		return "", abErr(err.Error())
	}
	u, err := url.Parse(q.URL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return q.ID, abErr("só http(s)")
	}
	var dest, tmp string
	if q.ToDownloads {
		home, err := os.UserHomeDir()
		if err != nil {
			return q.ID, abErr(err.Error())
		}
		dir := filepath.Join(home, "Downloads")
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return q.ID, abErr(err.Error())
		}
		if dest, err = uniqueDownload(dir, q.Path); err != nil {
			return q.ID, abErr(err.Error())
		}
		tmp = dest + ".ab-part"
	} else {
		if dest, err = fsPathFor(q.Path); err != nil {
			return q.ID, abErr(err.Error())
		}
		if dest == filepath.Join(dataDirPath, "files") {
			return q.ID, abErr("caminho inválido")
		}
		if st, err := os.Stat(dest); err == nil && st.IsDir() {
			return q.ID, abErr("caminho inválido")
		}
		if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
			return q.ID, abErr(err.Error())
		}
		tmp = dest + ".ab-tmp"
	}
	idle := time.Duration(q.Timeout) * time.Millisecond
	if idle <= 0 || idle > 5*time.Minute {
		idle = 30 * time.Second
	}
	ctx, cancel := context.WithCancel(context.Background())
	var stalled bool
	var stallMu sync.Mutex
	watch := time.AfterFunc(idle, func() { stallMu.Lock(); stalled = true; stallMu.Unlock(); cancel() })
	httpMu.Lock()
	httpCancel[q.ID] = cancel
	httpMu.Unlock()
	defer func() {
		watch.Stop()
		cancel()
		httpMu.Lock()
		delete(httpCancel, q.ID)
		httpMu.Unlock()
	}()
	fail := func(err error) (string, map[string]any) {
		_ = os.Remove(tmp)
		stallMu.Lock()
		s := stalled
		stallMu.Unlock()
		if s {
			return q.ID, abErr("tempo esgotado")
		}
		return q.ID, abErr(strings.TrimPrefix(err.Error(), "Get \""+q.URL+"\": "))
	}
	req, err := http.NewRequestWithContext(ctx, "GET", q.URL, nil)
	if err != nil {
		return q.ID, abErr(err.Error())
	}
	for _, h := range q.Headers {
		if len(h) == 2 {
			req.Header.Add(h[0], h[1])
		}
	}
	if req.Header.Get("User-Agent") == "" {
		req.Header.Set("User-Agent", appCfg.Name+"/"+appCfg.Version)
	}
	resp, err := (&http.Client{}).Do(req)
	if err != nil {
		return fail(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return q.ID, abErr(fmt.Sprintf("HTTP %d", resp.StatusCode))
	}
	f, err := os.Create(tmp)
	if err != nil {
		return q.ID, abErr(err.Error())
	}
	total := resp.ContentLength
	if total < 0 {
		total = 0
	}
	var loaded int64
	var last time.Time
	buf := make([]byte, 64<<10)
	for {
		n, rerr := resp.Body.Read(buf)
		if n > 0 {
			watch.Reset(idle)
			if _, werr := f.Write(buf[:n]); werr != nil {
				f.Close()
				return fail(werr)
			}
			loaded += int64(n)
			if time.Since(last) > 150*time.Millisecond {
				last = time.Now()
				progressJS(w, q.ID, loaded, total)
			}
		}
		if rerr == io.EOF {
			break
		}
		if rerr != nil {
			f.Close()
			return fail(rerr)
		}
	}
	if err := f.Close(); err != nil {
		return fail(err)
	}
	if err := os.Rename(tmp, dest); err != nil {
		_ = os.Remove(dest)
		if err := os.Rename(tmp, dest); err != nil {
			return fail(err)
		}
	}
	if total == 0 {
		total = loaded
	}
	progressJS(w, q.ID, loaded, total)
	shown := q.Path
	if q.ToDownloads {
		shown = dest
	}
	return q.ID, map[string]any{"path": shown, "size": loaded, "status": resp.StatusCode}
}

// ───────────────────────── sistema: área de transferência, ecrã ligado, aparelho ─────────────────────────

// Janela com barra de título própria: drag | minimize | maximize (alterna com restaurar) | close.
// windowOp (main_*.go) corre na thread da janela; no drag só volta quando o utilizador larga o botão.
func windowRun(w binder, op string) string {
	if !appCfg.CustomTitlebar() {
		return `{"ok":false}`
	}
	w.Dispatch(func() { windowOp(op) })
	return `{"ok":true}`
}

// op: clipboardRead | clipboardWrite (arg = texto) | wake (arg = "1"/"0") | device. Devolve JSON.
func sysRun(op, arg string) string {
	var out map[string]any
	var err error
	switch op {
	case "clipboardRead":
		var t string
		if t, err = clipboardGet(); err == nil {
			out = map[string]any{"text": t}
		}
	case "clipboardWrite":
		if err = clipboardSet(arg); err == nil {
			out = map[string]any{"ok": true}
		}
	case "wake":
		if err = wakeSet(arg == "1"); err == nil {
			out = map[string]any{"ok": true}
		}
	case "open":
		err = openPathNative(arg)
		if err == nil {
			out = map[string]any{"ok": true}
		}
	case "netinfo":
		out = map[string]any{"ips": localIPs()}
	case "device":
		name, ver, model := osInfo()
		out = map[string]any{"os": name, "osVersion": ver, "model": model}
		if lvl, charging, ok := batteryInfo(); ok {
			out["battery"] = map[string]any{"level": lvl, "charging": charging}
		}
	default:
		err = errors.New("operação desconhecida")
	}
	if err != nil {
		out = abErr(err.Error())
	}
	b, _ := json.Marshal(out)
	return string(b)
}

// ───────────────────────── «Guardar como» e abrir ficheiros ─────────────────────────

func runSave(raw string) (string, map[string]any) {
	var q struct {
		ID   string `json:"id"`
		Name string `json:"name"`
		Data string `json:"data"`
	}
	if err := json.Unmarshal([]byte(raw), &q); err != nil {
		return "", abErr(err.Error())
	}
	data, err := base64.StdEncoding.DecodeString(q.Data)
	if err != nil {
		return q.ID, abErr("conteúdo inválido")
	}
	name := safeName(filepath.Base(q.Name))
	path, err := chooseSave(name)
	if err != nil {
		return q.ID, abErr(err.Error())
	}
	if path == "" {
		return q.ID, map[string]any{"saved": false}
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		return q.ID, abErr(err.Error())
	}
	return q.ID, map[string]any{"saved": true, "name": filepath.Base(path), "size": len(data), "path": path}
}

var abBlockedOpen = regexp.MustCompile(`(?i)\.(exe|msi|bat|cmd|com|scr|ps1|vbs|vbe|js|jse|wsf|hta|jar|lnk|reg|dll|sh|run|appimage|desktop|apk)$`)

// arg = {"path": ..., "downloads": bool}. Só a pasta privada da app ou o nome de um ficheiro das Transferências.
func openPathNative(arg string) error {
	var q struct {
		Path      string `json:"path"`
		Downloads bool   `json:"downloads"`
	}
	if err := json.Unmarshal([]byte(arg), &q); err != nil {
		return err
	}
	if abBlockedOpen.MatchString(q.Path) {
		return errors.New("este tipo de ficheiro não pode ser aberto por aqui")
	}
	var target string
	if q.Downloads {
		home, err := os.UserHomeDir()
		if err != nil {
			return err
		}
		name := q.Path[strings.LastIndexAny(q.Path, "/\\")+1:]
		target = filepath.Join(home, "Downloads", name)
	} else {
		var err error
		if target, err = fsPathFor(q.Path); err != nil {
			return err
		}
	}
	if st, err := os.Stat(target); err != nil || st.IsDir() {
		return errors.New("o ficheiro não existe")
	}
	return openURL(target)
}

// ───────────────────────── WebSocket nativo (RFC 6455, só biblioteca padrão) ─────────────────────────

const (
	wsGUID   = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
	wsMaxMsg = 64 << 20
)

type abWS struct {
	conn    net.Conn
	wmu     sync.Mutex
	closing bool
	code    int
	reason  string
}

var (
	wsMu    sync.Mutex
	wsConns = map[string]*abWS{}
)

func wsEmit(w binder, id string, ev map[string]any) {
	b, _ := json.Marshal(ev)
	idb, _ := json.Marshal(id)
	js := "window.__abWs&&window.__abWs(" + string(idb) + "," + string(b) + ")"
	w.Dispatch(func() { w.Eval(js) })
}

func wsOpen(w binder, id, raw string) {
	go func() {
		fail := func(msg string) {
			wsMu.Lock()
			delete(wsConns, id)
			wsMu.Unlock()
			wsEmit(w, id, map[string]any{"kind": "error", "message": msg})
			wsEmit(w, id, map[string]any{"kind": "close", "code": 1006, "reason": "", "clean": false})
		}
		var q struct {
			URL       string     `json:"url"`
			Protocols []string   `json:"protocols"`
			Headers   [][]string `json:"headers"`
		}
		if err := json.Unmarshal([]byte(raw), &q); err != nil {
			fail(err.Error())
			return
		}
		u, err := url.Parse(q.URL)
		if err != nil || (u.Scheme != "ws" && u.Scheme != "wss") {
			fail("só ws:// e wss://")
			return
		}
		port := u.Port()
		if port == "" {
			port = "80"
			if u.Scheme == "wss" {
				port = "443"
			}
		}
		addr := net.JoinHostPort(u.Hostname(), port)
		d := net.Dialer{Timeout: 20 * time.Second}
		var conn net.Conn
		if u.Scheme == "wss" {
			conn, err = tls.DialWithDialer(&d, "tcp", addr, &tls.Config{ServerName: u.Hostname()})
		} else {
			conn, err = d.Dial("tcp", addr)
		}
		if err != nil {
			fail(err.Error())
			return
		}
		kb := make([]byte, 16)
		_, _ = rand.Read(kb)
		key := base64.StdEncoding.EncodeToString(kb)
		var sb strings.Builder
		sb.WriteString("GET " + u.RequestURI() + " HTTP/1.1\r\nHost: " + u.Host + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: " + key + "\r\nSec-WebSocket-Version: 13\r\n")
		if len(q.Protocols) > 0 {
			sb.WriteString("Sec-WebSocket-Protocol: " + strings.Join(q.Protocols, ", ") + "\r\n")
		}
		hasUA := false
		for _, h := range q.Headers {
			if len(h) != 2 || strings.ContainsAny(h[0]+h[1], "\r\n") {
				continue
			}
			l := strings.ToLower(h[0])
			if l == "upgrade" || l == "connection" || l == "host" || strings.HasPrefix(l, "sec-websocket-") {
				continue
			}
			if l == "user-agent" {
				hasUA = true
			}
			sb.WriteString(h[0] + ": " + h[1] + "\r\n")
		}
		if !hasUA {
			sb.WriteString("User-Agent: " + appCfg.Name + "/" + appCfg.Version + "\r\n")
		}
		sb.WriteString("\r\n")
		_ = conn.SetDeadline(time.Now().Add(20 * time.Second))
		if _, err := conn.Write([]byte(sb.String())); err != nil {
			conn.Close()
			fail(err.Error())
			return
		}
		br := bufio.NewReader(conn)
		resp, err := http.ReadResponse(br, &http.Request{Method: "GET"})
		if err != nil {
			conn.Close()
			fail(err.Error())
			return
		}
		sum := sha1.Sum([]byte(key + wsGUID))
		if resp.StatusCode != 101 || !strings.EqualFold(resp.Header.Get("Upgrade"), "websocket") ||
			resp.Header.Get("Sec-WebSocket-Accept") != base64.StdEncoding.EncodeToString(sum[:]) {
			conn.Close()
			fail(fmt.Sprintf("o servidor recusou a ligação (HTTP %d)", resp.StatusCode))
			return
		}
		_ = conn.SetDeadline(time.Time{})
		c := &abWS{conn: conn}
		wsMu.Lock()
		wsConns[id] = c
		wsMu.Unlock()
		wsEmit(w, id, map[string]any{"kind": "open", "protocol": resp.Header.Get("Sec-WebSocket-Protocol")})
		c.readLoop(w, id, br)
	}()
}

func (c *abWS) write(op byte, payload []byte) error {
	c.wmu.Lock()
	defer c.wmu.Unlock()
	hdr := []byte{0x80 | op}
	n := len(payload)
	switch {
	case n < 126:
		hdr = append(hdr, 0x80|byte(n))
	case n < 65536:
		hdr = append(hdr, 0x80|126, byte(n>>8), byte(n))
	default:
		hdr = append(hdr, 0x80|127)
		var x [8]byte
		binary.BigEndian.PutUint64(x[:], uint64(n))
		hdr = append(hdr, x[:]...)
	}
	var mask [4]byte
	_, _ = rand.Read(mask[:])
	hdr = append(hdr, mask[:]...)
	body := make([]byte, n)
	for i := range payload {
		body[i] = payload[i] ^ mask[i%4]
	}
	_ = c.conn.SetWriteDeadline(time.Now().Add(30 * time.Second))
	_, err := c.conn.Write(append(hdr, body...))
	return err
}

func (c *abWS) readLoop(w binder, id string, br *bufio.Reader) {
	stop := make(chan struct{})
	go func() {
		t := time.NewTicker(30 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-t.C:
				_ = c.write(0x9, nil)
			case <-stop:
				return
			}
		}
	}()
	code, reason, clean := 1006, "", false
	var msg []byte
	var msgOp byte
	var rerr error
loop:
	for {
		var b [2]byte
		if _, rerr = io.ReadFull(br, b[:]); rerr != nil {
			break
		}
		fin, op, masked, n := b[0]&0x80 != 0, b[0]&0x0f, b[1]&0x80 != 0, uint64(b[1]&0x7f)
		if n == 126 {
			var x [2]byte
			if _, rerr = io.ReadFull(br, x[:]); rerr != nil {
				break
			}
			n = uint64(binary.BigEndian.Uint16(x[:]))
		} else if n == 127 {
			var x [8]byte
			if _, rerr = io.ReadFull(br, x[:]); rerr != nil {
				break
			}
			n = binary.BigEndian.Uint64(x[:])
		}
		var mask [4]byte
		if masked {
			if _, rerr = io.ReadFull(br, mask[:]); rerr != nil {
				break
			}
		}
		if n > wsMaxMsg {
			rerr = errors.New("mensagem demasiado grande")
			code = 1009
			break
		}
		payload := make([]byte, n)
		if _, rerr = io.ReadFull(br, payload); rerr != nil {
			break
		}
		if masked {
			for i := range payload {
				payload[i] ^= mask[i%4]
			}
		}
		switch op {
		case 0x0, 0x1, 0x2:
			if op != 0 {
				msg, msgOp = payload, op
			} else {
				msg = append(msg, payload...)
			}
			if len(msg) > wsMaxMsg {
				rerr = errors.New("mensagem demasiado grande")
				code = 1009
				break loop
			}
			if fin {
				if msgOp == 0x1 {
					wsEmit(w, id, map[string]any{"kind": "message", "data": string(msg)})
				} else {
					wsEmit(w, id, map[string]any{"kind": "message", "binary": true, "data": base64.StdEncoding.EncodeToString(msg)})
				}
				msg = nil
			}
		case 0x8:
			code = 1005
			if len(payload) >= 2 {
				code = int(binary.BigEndian.Uint16(payload[:2]))
				reason = string(payload[2:])
			}
			clean = true
			if !c.closing {
				echo := payload
				if len(echo) > 2 {
					echo = echo[:2]
				}
				_ = c.write(0x8, echo)
			}
			break loop
		case 0x9:
			_ = c.write(0xA, payload)
		}
	}
	close(stop)
	c.conn.Close()
	wsMu.Lock()
	delete(wsConns, id)
	wsMu.Unlock()
	if rerr != nil {
		if c.closing {
			code, reason = c.code, c.reason
		} else {
			wsEmit(w, id, map[string]any{"kind": "error", "message": rerr.Error()})
		}
	}
	wsEmit(w, id, map[string]any{"kind": "close", "code": code, "reason": reason, "clean": clean})
}

func wsSend(id, raw string) {
	wsMu.Lock()
	c := wsConns[id]
	wsMu.Unlock()
	if c == nil {
		return
	}
	var q struct {
		Data   string `json:"data"`
		Binary bool   `json:"binary"`
	}
	if json.Unmarshal([]byte(raw), &q) != nil {
		return
	}
	if q.Binary {
		if b, err := base64.StdEncoding.DecodeString(q.Data); err == nil {
			_ = c.write(0x2, b)
		}
		return
	}
	_ = c.write(0x1, []byte(q.Data))
}

func wsClose(id, raw string) {
	wsMu.Lock()
	c := wsConns[id]
	wsMu.Unlock()
	if c == nil {
		return
	}
	var q struct {
		Code   int    `json:"code"`
		Reason string `json:"reason"`
	}
	_ = json.Unmarshal([]byte(raw), &q)
	if q.Code != 1000 && (q.Code < 3000 || q.Code > 4999) {
		q.Code = 1000
	}
	if len(q.Reason) > 120 {
		q.Reason = q.Reason[:120]
	}
	c.closing, c.code, c.reason = true, q.Code, q.Reason
	p := []byte{byte(q.Code >> 8), byte(q.Code)}
	_ = c.write(0x8, append(p, q.Reason...))
	_ = c.conn.SetReadDeadline(time.Now().Add(5 * time.Second)) // se o servidor não responder, fecha à força
}

// ───────────────────────── AppBridge.net: TCP, UDP e servidor HTTP ─────────────────────────
// Três chamadas (open, send, close); os eventos voltam por window.__abNet(id, evento).

type abNetEntry struct {
	kind   string
	conn   net.Conn
	ln     net.Listener
	pc     net.PacketConn
	srv    *http.Server
	wq     chan func()
	mu     sync.Mutex
	closed bool
	closing bool
}

type abNetResp struct {
	Status  int        `json:"status"`
	Headers [][]string `json:"headers"`
	Data    string     `json:"data"`
}

const (
	netMaxEntries = 64
	netMaxBody    = 16 << 20
)

var (
	netMu      sync.Mutex
	netEntries = map[string]*abNetEntry{}
	netPending = map[string]chan abNetResp{}
	netSeq     int
)

func netEmit(w binder, id string, ev map[string]any) {
	b, _ := json.Marshal(ev)
	idb, _ := json.Marshal(id)
	js := "window.__abNet&&window.__abNet(" + string(idb) + "," + string(b) + ")"
	w.Dispatch(func() { w.Eval(js) })
}

func netNextID(prefix string) string {
	netMu.Lock()
	defer netMu.Unlock()
	netSeq++
	return fmt.Sprintf("%s%d_%d", prefix, netSeq, time.Now().UnixNano()%100000)
}

func (e *abNetEntry) startWriter() {
	e.wq = make(chan func(), 1024)
	go func() {
		for f := range e.wq {
			f()
		}
	}()
}

func netFinish(w binder, id string, e *abNetEntry, msg string) {
	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		return
	}
	e.closed = true
	e.mu.Unlock()
	netMu.Lock()
	delete(netEntries, id)
	netMu.Unlock()
	if e.conn != nil {
		e.conn.Close()
	}
	if e.ln != nil {
		e.ln.Close()
	}
	if e.pc != nil {
		e.pc.Close()
	}
	if e.srv != nil {
		e.srv.Close()
	}
	if e.wq != nil {
		close(e.wq)
	}
	ev := map[string]any{"kind": "close"}
	if msg != "" {
		ev["message"] = msg
	}
	netEmit(w, id, ev)
}

func netFail(w binder, id string, e *abNetEntry, err error) {
	e.mu.Lock()
	done, closing := e.closed, e.closing
	e.mu.Unlock()
	if done {
		return
	}
	if closing { // fechado pela app: não é um erro
		netFinish(w, id, e, "")
		return
	}
	netEmit(w, id, map[string]any{"kind": "error", "message": err.Error()})
	netFinish(w, id, e, err.Error())
}

func netReady(w binder, id string, local, remote net.Addr) {
	ev := map[string]any{"kind": "ready", "localAddress": "", "localPort": 0, "remoteAddress": "", "remotePort": 0}
	split := func(a net.Addr, hk, pk string) {
		if a == nil {
			return
		}
		h, p, err := net.SplitHostPort(a.String())
		if err == nil {
			ev[hk] = h
			var n int
			fmt.Sscanf(p, "%d", &n)
			ev[pk] = n
		}
	}
	split(local, "localAddress", "localPort")
	split(remote, "remoteAddress", "remotePort")
	netEmit(w, id, ev)
}

func netBindHost(lan bool) string {
	if lan {
		return "0.0.0.0"
	}
	return "127.0.0.1"
}

func netOpen(w binder, id, raw string) {
	go func() {
		var q struct {
			Kind      string `json:"kind"`
			Host      string `json:"host"`
			Port      int    `json:"port"`
			TLS       bool   `json:"tls"`
			Timeout   int    `json:"timeout"`
			Lan       bool   `json:"lan"`
			Broadcast bool   `json:"broadcast"`
		}
		e := &abNetEntry{}
		fail := func(err error) {
			if e.kind == "" {
				netEmit(w, id, map[string]any{"kind": "error", "message": err.Error()})
				netEmit(w, id, map[string]any{"kind": "close", "message": err.Error()})
				return
			}
			netFail(w, id, e, err)
		}
		if err := json.Unmarshal([]byte(raw), &q); err != nil {
			fail(err)
			return
		}
		e.kind = q.Kind
		netMu.Lock()
		if len(netEntries) >= netMaxEntries {
			netMu.Unlock()
			e.kind = ""
			fail(fmt.Errorf("demasiados sockets abertos (máx. %d)", netMaxEntries))
			return
		}
		netEntries[id] = e
		netMu.Unlock()
		addr := net.JoinHostPort(netBindHost(q.Lan), fmt.Sprint(q.Port))
		switch q.Kind {
		case "tcp":
			if q.Timeout <= 0 {
				q.Timeout = 15000
			}
			d := &net.Dialer{Timeout: time.Duration(q.Timeout) * time.Millisecond}
			target := net.JoinHostPort(q.Host, fmt.Sprint(q.Port))
			var c net.Conn
			var err error
			if q.TLS {
				c, err = tls.DialWithDialer(d, "tcp", target, &tls.Config{ServerName: q.Host})
			} else {
				c, err = d.Dial("tcp", target)
			}
			if err != nil {
				fail(err)
				return
			}
			e.conn = c
			e.startWriter()
			netReady(w, id, c.LocalAddr(), c.RemoteAddr())
			netReadLoop(w, id, e, c)
		case "tcpListen":
			ln, err := net.Listen("tcp", addr)
			if err != nil {
				fail(err)
				return
			}
			e.ln = ln
			netReady(w, id, ln.Addr(), nil)
			for {
				c, err := ln.Accept()
				if err != nil {
					break
				}
				cid := netNextID("c")
				ce := &abNetEntry{kind: "tcp", conn: c}
				netMu.Lock()
				full := len(netEntries) >= netMaxEntries
				if !full {
					netEntries[cid] = ce
				}
				netMu.Unlock()
				if full {
					c.Close()
					continue
				}
				ce.startWriter()
				h, p, _ := net.SplitHostPort(c.RemoteAddr().String())
				var pn int
				fmt.Sscanf(p, "%d", &pn)
				netEmit(w, id, map[string]any{"kind": "connection", "conn": cid, "remoteAddress": h, "remotePort": pn})
				go netReadLoop(w, cid, ce, c)
			}
			netFinish(w, id, e, "")
		case "udp":
			pc, err := net.ListenPacket("udp4", addr)
			if err != nil {
				fail(err)
				return
			}
			e.pc = pc
			e.startWriter()
			netReady(w, id, pc.LocalAddr(), nil)
			buf := make([]byte, 65535)
			for {
				n, from, err := pc.ReadFrom(buf)
				if err != nil {
					netFail(w, id, e, err)
					return
				}
				h, p, _ := net.SplitHostPort(from.String())
				var pn int
				fmt.Sscanf(p, "%d", &pn)
				netEmit(w, id, map[string]any{"kind": "message", "address": h, "port": pn, "data": base64.StdEncoding.EncodeToString(buf[:n])})
			}
		case "http":
			ln, err := net.Listen("tcp", addr)
			if err != nil {
				fail(err)
				return
			}
			e.ln = ln
			e.srv = &http.Server{
				ReadHeaderTimeout: 15 * time.Second,
				Handler:           http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) { netServeHTTP(w, id, rw, r) }),
			}
			netReady(w, id, ln.Addr(), nil)
			e.srv.Serve(ln)
			netFinish(w, id, e, "")
		default:
			fail(fmt.Errorf("tipo de socket desconhecido"))
		}
	}()
}

func netReadLoop(w binder, id string, e *abNetEntry, c net.Conn) {
	buf := make([]byte, 32768)
	for {
		n, err := c.Read(buf)
		if n > 0 {
			netEmit(w, id, map[string]any{"kind": "data", "data": base64.StdEncoding.EncodeToString(buf[:n])})
		}
		if err != nil {
			if err == io.EOF {
				netFinish(w, id, e, "")
			} else {
				netFail(w, id, e, err)
			}
			return
		}
	}
}

func netServeHTTP(w binder, id string, rw http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(rw, r.Body, netMaxBody))
	if err != nil {
		http.Error(rw, "corpo demasiado grande (máx. 16 MB)", http.StatusRequestEntityTooLarge)
		return
	}
	rid := netNextID("r")
	ch := make(chan abNetResp, 1)
	netMu.Lock()
	netPending[rid] = ch
	netMu.Unlock()
	defer func() {
		netMu.Lock()
		delete(netPending, rid)
		netMu.Unlock()
	}()
	var hs [][]string
	for k, vs := range r.Header {
		for _, v := range vs {
			hs = append(hs, []string{k, v})
		}
	}
	if r.Host != "" {
		hs = append(hs, []string{"Host", r.Host})
	}
	remote, _, _ := net.SplitHostPort(r.RemoteAddr)
	netEmit(w, id, map[string]any{"kind": "request", "req": rid, "method": r.Method, "path": r.RequestURI, "headers": hs,
		"remoteAddress": remote, "data": base64.StdEncoding.EncodeToString(body)})
	select {
	case resp := <-ch:
		if resp.Status < 100 || resp.Status > 599 {
			http.Error(rw, "estado HTTP inválido", http.StatusInternalServerError)
			return
		}
		data, _ := base64.StdEncoding.DecodeString(resp.Data)
		for _, h := range resp.Headers {
			if len(h) != 2 || strings.ContainsAny(h[0]+h[1], "\r\n") {
				continue
			}
			switch strings.ToLower(h[0]) {
			case "content-length", "connection", "transfer-encoding":
				continue
			}
			rw.Header().Add(h[0], h[1])
		}
		rw.WriteHeader(resp.Status)
		rw.Write(data)
	case <-time.After(30 * time.Second):
		http.Error(rw, "a app não respondeu a tempo", http.StatusGatewayTimeout)
	case <-r.Context().Done():
	}
}

func netSend(id, raw string) string {
	netMu.Lock()
	ch := netPending[id]
	e := netEntries[id]
	netMu.Unlock()
	errJSON := func(m string) string { b, _ := json.Marshal(map[string]any{"error": m}); return string(b) }
	if ch != nil {
		var r abNetResp
		if err := json.Unmarshal([]byte(raw), &r); err != nil {
			return errJSON(err.Error())
		}
		select {
		case ch <- r:
		default:
		}
		return ""
	}
	if e == nil || e.wq == nil {
		return errJSON("o socket está fechado")
	}
	var q struct {
		Data string `json:"data"`
		Host string `json:"host"`
		Port int    `json:"port"`
	}
	if err := json.Unmarshal([]byte(raw), &q); err != nil {
		return errJSON(err.Error())
	}
	data, err := base64.StdEncoding.DecodeString(q.Data)
	if err != nil {
		return errJSON("dados inválidos")
	}
	var f func()
	switch e.kind {
	case "tcp":
		f = func() { e.conn.Write(data) }
	case "udp":
		f = func() {
			a, err := net.ResolveUDPAddr("udp4", net.JoinHostPort(q.Host, fmt.Sprint(q.Port)))
			if err == nil {
				e.pc.WriteTo(data, a)
			}
		}
	default:
		return errJSON("este socket não envia dados")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.closed {
		return errJSON("o socket está fechado")
	}
	select {
	case e.wq <- f:
		return ""
	default:
		return errJSON("fila de envio cheia")
	}
}

func netClose(id string) {
	netMu.Lock()
	e := netEntries[id]
	netMu.Unlock()
	if e == nil {
		return
	}
	// fechar a ligação faz o ciclo de leitura terminar e emitir "close"
	e.mu.Lock()
	e.closing = true
	e.mu.Unlock()
	if e.conn != nil {
		e.conn.Close()
	}
	if e.ln != nil {
		e.ln.Close()
	}
	if e.pc != nil {
		e.pc.Close()
	}
	if e.srv != nil {
		e.srv.Close()
	}
}

func localIPs() []string {
	out := []string{}
	ifs, err := net.Interfaces()
	if err != nil {
		return out
	}
	for _, ifc := range ifs {
		if ifc.Flags&net.FlagUp == 0 || ifc.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := ifc.Addrs()
		for _, a := range addrs {
			if ipn, ok := a.(*net.IPNet); ok && ipn.IP.To4() != nil {
				out = append(out, ipn.IP.String())
			}
		}
	}
	return out
}

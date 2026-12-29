// AppBridge.notify no Windows e no Linux: opções, imagens e toques.
// O que cada sistema consegue mostrar está em notify_windows.go e notify_linux.go.
package main

import (
	"crypto/sha1"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

type noteAction struct{ ID, Title string }

type note struct {
	ID, Title, Body, Subtitle, Priority string
	Icon, Image                         string // ficheiros no disco ("" = sem imagem)
	Data                                json.RawMessage
	Actions                             []noteAction
	Silent                              *bool // nil = o app não disse
	Ongoing                             bool
	HasProgress                         bool
	Progress                            float64 // 0..1; -1 = indeterminada
}

// O que se guarda de cada notificação para o evento "notification" quando alguém lhe toca.
type noteMeta struct {
	id   string
	data json.RawMessage
}

const noteImageMax = 5 << 20

var (
	noteBinder binder
	noteOta    *Ota
	noteOnce   sync.Once
	noteQueue  chan func()
)

// Uma só linha trata das notificações, pela ordem de chegada e fora da linha da janela.
func sendNote(title, body, opts string) {
	noteOnce.Do(func() {
		noteQueue = make(chan func(), 64)
		go func() {
			runtime.LockOSThread() // o COM do Windows fica sempre na mesma linha
			cleanNoteFiles()
			noteInit()
			for f := range noteQueue {
				f()
			}
		}()
	})
	select {
	case noteQueue <- func() { noteShow(parseNote(title, body, opts)) }:
	default: // mais de 64 por mostrar: deixa cair em vez de parar a janela
	}
}

func noteString(v any) string {
	switch s := v.(type) {
	case string:
		return s
	case float64:
		return strconv.FormatFloat(s, 'f', -1, 64)
	}
	return ""
}

func parseNote(title, body, opts string) note {
	var o map[string]any
	_ = json.Unmarshal([]byte(opts), &o)
	n := note{
		Title:    title,
		Body:     body,
		ID:       noteString(o["id"]),
		Subtitle: noteString(o["subtitle"]),
		Priority: noteString(o["priority"]),
		Icon:     noteFile(noteString(o["icon"])),
		Image:    noteFile(noteString(o["image"])),
	}
	if d, ok := o["data"]; ok {
		n.Data, _ = json.Marshal(d)
	}
	if s, ok := o["silent"].(bool); ok {
		n.Silent = &s
	}
	n.Ongoing, _ = o["ongoing"].(bool)
	list, _ := o["actions"].([]any)
	for _, v := range list {
		a, _ := v.(map[string]any)
		id, t := noteString(a["id"]), noteString(a["title"])
		if id == "" || len(n.Actions) == 3 {
			continue
		}
		if t == "" {
			t = id
		}
		n.Actions = append(n.Actions, noteAction{id, t})
	}
	switch p := o["progress"].(type) {
	case string:
		if p == "indeterminate" {
			n.HasProgress, n.Progress = true, -1
		}
	case float64:
		n.HasProgress, n.Progress = true, p
	case map[string]any:
		value, _ := p["value"].(float64)
		max, ok := p["max"].(float64)
		if !ok {
			max = 100
		}
		if max > 0 {
			n.HasProgress, n.Progress = true, value/max
		}
	}
	if n.HasProgress && n.Progress != -1 {
		if n.Progress < 0 {
			n.Progress = 0
		} else if n.Progress > 1 {
			n.Progress = 1
		}
	}
	return n
}

func noteDir() string { return filepath.Join(dataDirPath, "notif") }

// As cópias de imagens para as notificações não se acumulam: saem ao fim de uma semana.
func cleanNoteFiles() {
	files, _ := os.ReadDir(noteDir())
	for _, f := range files {
		if info, err := f.Info(); err == nil && time.Since(info.ModTime()) > 7*24*time.Hour {
			_ = os.Remove(filepath.Join(noteDir(), f.Name()))
		}
	}
}

// "img/a.png" (ficheiro da app), "fs:pasta/a.png" (AppBridge.fs) ou "data:image/png;base64,...".
// Devolve um ficheiro no disco, que é o que os dois sistemas sabem ler.
func noteFile(ref string) string {
	if ref == "" {
		return ""
	}
	var data []byte
	ext := ".png"
	switch {
	case strings.HasPrefix(ref, "data:"):
		head, b64, ok := strings.Cut(ref, ",")
		if !ok || !strings.HasSuffix(head, ";base64") {
			return ""
		}
		if strings.Contains(head, "image/jpeg") {
			ext = ".jpg"
		} else if strings.Contains(head, "image/gif") {
			ext = ".gif"
		}
		data, _ = base64.StdEncoding.DecodeString(b64)
	case strings.HasPrefix(ref, "fs:"):
		f, err := fsPathFor(strings.TrimPrefix(ref, "fs:"))
		if err != nil {
			return ""
		}
		if st, err := os.Stat(f); err != nil || st.IsDir() || st.Size() > noteImageMax {
			return ""
		}
		return f
	default:
		p := path.Clean("/" + ref)[1:]
		if p == "" || strings.ContainsAny(p, `\:`) {
			return ""
		}
		if root, ok := noteOta.Active(); ok {
			f := filepath.Join(root, filepath.FromSlash(p))
			if st, err := os.Stat(f); err == nil && !st.IsDir() && st.Size() <= noteImageMax {
				return f
			}
		}
		data, _ = wwwFS.ReadFile("www/" + p)
		ext = strings.ToLower(path.Ext(p))
	}
	switch ext {
	case ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".ico":
	default:
		ext = ".png"
	}
	if len(data) == 0 || len(data) > noteImageMax {
		return ""
	}
	sum := sha1.Sum(data)
	f := filepath.Join(noteDir(), hex.EncodeToString(sum[:8])+ext)
	if _, err := os.Stat(f); err != nil {
		if os.MkdirAll(noteDir(), 0o755) != nil || os.WriteFile(f, data, 0o600) != nil {
			return ""
		}
	}
	return f
}

// Toque na notificação (action "") ou num botão: traz a janela para a frente e avisa o JavaScript.
func noteEvent(m noteMeta, action string) {
	ev, err := json.Marshal(map[string]any{"type": "notification", "id": m.id, "action": action, "data": m.data})
	if err != nil {
		return
	}
	noteBinder.Dispatch(func() {
		presentWindow()
		noteBinder.Eval("window.__abEvent&&window.__abEvent(" + string(ev) + ")")
	})
}

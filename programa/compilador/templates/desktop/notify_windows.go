// Notificações do Windows (toast). Não mostra cor, barra de progresso com o mesmo id não substitui a
// anterior, e os toques só chegam com a app aberta.
package main

import (
	"bytes"
	"crypto/sha1"
	"encoding/xml"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"

	"git.sr.ht/~jackmordaunt/go-toast/wintoast"
)

var (
	toastMu    sync.Mutex
	toastMeta  = map[string]noteMeta{}
	toastOrder []string
)

func noteInit() {
	name := strings.NewReplacer(`\`, " ", "/", " ").Replace(appCfg.Name)
	if name == "" {
		name = appCfg.ID
	}
	// um identificador por app, para o toque numa notificação não ir parar a outra app
	h := sha1.Sum([]byte("appbuilder-toast:" + appCfg.ID))
	guid := fmt.Sprintf("{%X-%X-%X-%X-%X}", h[0:4], h[4:6], h[6:8], h[8:10], h[10:16])
	wintoast.SetActivationCallback(func(_, args string, _ []wintoast.UserData) {
		token, action, _ := strings.Cut(args, "|")
		toastMu.Lock()
		m, ok := toastMeta[token]
		toastMu.Unlock()
		if ok {
			noteEvent(m, action)
		}
	})
	// O nome e o ícone que aparecem no topo da notificação. O Windows guarda o caminho do ícone só da
	// primeira vez: o ficheiro tem de ter sempre o mesmo nome e não pode entrar na limpeza de noteDir.
	icon := filepath.Join(dataDirPath, "notif-icon.png")
	if data, err := wwwFS.ReadFile("www/icon.png"); err != nil || os.WriteFile(icon, data, 0o600) != nil {
		icon = ""
	}
	if err := wintoast.SetAppData(wintoast.AppData{AppID: name, GUID: guid, IconPath: icon}); err != nil {
		fmt.Fprintln(os.Stderr, "notificação:", err)
	}
}

func xmlText(s string) string {
	var b bytes.Buffer
	_ = xml.EscapeText(&b, []byte(s))
	return b.String()
}

func toastXML(n note, token string) string {
	var x strings.Builder
	fmt.Fprintf(&x, `<toast activationType="foreground" launch="%s|"`, token)
	if n.Ongoing {
		x.WriteString(` scenario="reminder"`) // fica no ecrã até o utilizador a fechar
	}
	fmt.Fprintf(&x, `><visual><binding template="ToastGeneric"><text>%s</text><text>%s</text>`, xmlText(n.Title), xmlText(n.Body))
	if n.Subtitle != "" {
		fmt.Fprintf(&x, `<text placement="attribution">%s</text>`, xmlText(n.Subtitle))
	}
	if n.Icon != "" {
		fmt.Fprintf(&x, `<image placement="appLogoOverride" src="%s"/>`, xmlText(n.Icon))
	}
	if n.Image != "" {
		fmt.Fprintf(&x, `<image placement="hero" src="%s"/>`, xmlText(n.Image))
	}
	if n.HasProgress {
		value := "indeterminate"
		if n.Progress >= 0 {
			value = strconv.FormatFloat(n.Progress, 'f', 3, 64)
		}
		fmt.Fprintf(&x, `<progress value="%s" status=""/>`, value)
	}
	x.WriteString(`</binding></visual>`)
	// sem opções não faz som; toca com priority "high" ou silent: false
	sound := n.Priority == "high"
	if n.Silent != nil {
		sound = !*n.Silent
	}
	if !sound {
		x.WriteString(`<audio silent="true"/>`)
	}
	if len(n.Actions) > 0 || n.Ongoing {
		x.WriteString(`<actions>`)
		for _, a := range n.Actions {
			fmt.Fprintf(&x, `<action content="%s" arguments="%s|%s" activationType="foreground"/>`, xmlText(a.Title), token, xmlText(a.ID))
		}
		if n.Ongoing { // "reminder" precisa de um botão; este é o "Ignorar" do sistema
			x.WriteString(`<action activationType="system" arguments="dismiss" content=""/>`)
		}
		x.WriteString(`</actions>`)
	}
	x.WriteString(`</toast>`)
	return x.String()
}

func noteShow(n note) {
	token := abToken()
	toastMu.Lock()
	toastMeta[token] = noteMeta{n.ID, n.Data}
	toastOrder = append(toastOrder, token)
	if len(toastOrder) > 100 {
		delete(toastMeta, toastOrder[0])
		toastOrder = toastOrder[1:]
	}
	toastMu.Unlock()
	// sem a alternativa por PowerShell da biblioteca: ela deixava o texto da notificação executar comandos
	if err := wintoast.Push(toastXML(n, token)); err != nil {
		fmt.Fprintln(os.Stderr, "notificação:", err)
	}
}

func presentWindow() {
	if iconic, _, _ := winUser32.NewProc("IsIconic").Call(mainHwnd); iconic != 0 {
		winUser32.NewProc("ShowWindow").Call(mainHwnd, 9) // SW_RESTORE
	}
	winUser32.NewProc("SetForegroundWindow").Call(mainHwnd)
}

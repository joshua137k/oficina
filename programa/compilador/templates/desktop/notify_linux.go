// Notificações do Linux (org.freedesktop.Notifications). O desenho é de cada ambiente gráfico:
// uns mostram os botões e a barra de progresso, outros ignoram-nos. A cor não se pode escolher.
package main

import (
	"fmt"
	"os"
	"sync"

	"github.com/gen2brain/beeep"
	"github.com/godbus/dbus/v5"
)

const notifyBus = "org.freedesktop.Notifications"

var (
	noteConn  *dbus.Conn
	noteMu    sync.Mutex
	noteShown = map[uint32]noteMeta{}
	noteByID  = map[string]uint32{} // o mesmo id substitui a notificação anterior
)

func noteInit() {
	beeep.AppName = appCfg.Name
	conn, err := dbus.SessionBus()
	if err != nil {
		return
	}
	noteConn = conn
	if conn.AddMatchSignal(dbus.WithMatchInterface(notifyBus), dbus.WithMatchMember("ActionInvoked")) != nil {
		return
	}
	signals := make(chan *dbus.Signal, 16)
	conn.Signal(signals)
	go func() {
		for s := range signals {
			if s.Name != notifyBus+".ActionInvoked" || len(s.Body) < 2 {
				continue
			}
			id, _ := s.Body[0].(uint32)
			key, _ := s.Body[1].(string)
			noteMu.Lock()
			m, ok := noteShown[id]
			noteMu.Unlock()
			if !ok {
				continue
			}
			if key == "default" {
				key = ""
			}
			noteEvent(m, key)
		}
	}()
}

func noteShow(n note) {
	icon := n.Icon
	if icon == "" {
		icon = noteFile("icon.png")
	}
	body := n.Body
	if n.Subtitle != "" {
		body = n.Subtitle + "\n" + body
	}
	// no texto e não na dica "value": o XFCE, por exemplo, trocava o título e o texto só pela barra
	if n.HasProgress && n.Progress >= 0 {
		body = fmt.Sprintf("%s (%d%%)", body, int(n.Progress*100+0.5))
	}
	if noteConn == nil {
		_ = beeep.Notify(n.Title, body, icon)
		return
	}
	actions := []string{"default", "Abrir"}
	for _, a := range n.Actions {
		actions = append(actions, a.ID, a.Title)
	}
	urgency := byte(1)
	switch n.Priority {
	case "low":
		urgency = 0
	case "high":
		urgency = 2
	}
	hints := map[string]dbus.Variant{"urgency": dbus.MakeVariant(urgency)}
	if n.Image != "" {
		hints["image-path"] = dbus.MakeVariant(n.Image)
	}
	if n.Silent != nil && *n.Silent {
		hints["suppress-sound"] = dbus.MakeVariant(true)
	}
	expire := int32(-1) // o que o sistema achar
	if n.Ongoing {
		hints["resident"] = dbus.MakeVariant(true)
		expire = 0
	}
	noteMu.Lock()
	replaces := noteByID[n.ID]
	noteMu.Unlock()
	var id uint32
	err := noteConn.Object(notifyBus, "/org/freedesktop/Notifications").
		Call(notifyBus+".Notify", 0, appCfg.Name, replaces, icon, n.Title, body, actions, hints, expire).Store(&id)
	if err != nil {
		fmt.Fprintln(os.Stderr, "notificação:", err)
		_ = beeep.Notify(n.Title, body, icon)
		return
	}
	noteMu.Lock()
	noteShown[id] = noteMeta{n.ID, n.Data}
	delete(noteShown, id-100) // guarda só as últimas
	if n.ID != "" {
		noteByID[n.ID] = id
	}
	noteMu.Unlock()
}

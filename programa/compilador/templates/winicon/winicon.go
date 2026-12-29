// Gera o recurso de ícone (.syso, COFF amd64) de um .exe a partir de um PNG. Só biblioteca padrão.
// Uso: go run winicon.go icon.png rsrc_windows_amd64.syso
package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
)

var sizes = []int{16, 24, 32, 48, 64, 128, 256}

func fail(err error) {
	fmt.Fprintln(os.Stderr, "winicon:", err)
	os.Exit(1)
}

// Reduz (média da área) ou aumenta para size x size, sem deformar: o que sobra fica transparente.
func scale(src image.Image, size int) *image.NRGBA {
	b := src.Bounds()
	side := b.Dx()
	if b.Dy() > side {
		side = b.Dy()
	}
	ox, oy := (side-b.Dx())/2, (side-b.Dy())/2
	out := image.NewNRGBA(image.Rect(0, 0, size, size))
	for y := 0; y < size; y++ {
		y0, y1 := y*side/size, (y+1)*side/size
		if y1 <= y0 {
			y1 = y0 + 1
		}
		for x := 0; x < size; x++ {
			x0, x1 := x*side/size, (x+1)*side/size
			if x1 <= x0 {
				x1 = x0 + 1
			}
			var r, g, bl, a, n uint64
			for sy := y0; sy < y1; sy++ {
				for sx := x0; sx < x1; sx++ {
					n++
					px, py := sx-ox, sy-oy
					if px < 0 || py < 0 || px >= b.Dx() || py >= b.Dy() {
						continue
					}
					cr, cg, cb, ca := src.At(b.Min.X+px, b.Min.Y+py).RGBA() // já multiplicados pelo alfa
					r, g, bl, a = r+uint64(cr), g+uint64(cg), bl+uint64(cb), a+uint64(ca)
				}
			}
			if a > 0 {
				out.SetNRGBA(x, y, color.NRGBA{uint8(r * 255 / a), uint8(g * 255 / a), uint8(bl * 255 / a), uint8(a / n >> 8)})
			}
		}
	}
	return out
}

// Os tamanhos pequenos vão em DIB de 32 bits (BGRA, de baixo para cima, mais a máscara); o de 256 em PNG.
func encode(img *image.NRGBA) []byte {
	size := img.Bounds().Dx()
	var buf bytes.Buffer
	if size >= 256 {
		if err := png.Encode(&buf, img); err != nil {
			fail(err)
		}
		return buf.Bytes()
	}
	put := func(v ...any) {
		for _, x := range v {
			_ = binary.Write(&buf, binary.LittleEndian, x)
		}
	}
	put(uint32(40), int32(size), int32(size*2), uint16(1), uint16(32), uint32(0), uint32(size*size*4), [4]uint32{})
	for y := size - 1; y >= 0; y-- {
		for x := 0; x < size; x++ {
			c := img.NRGBAAt(x, y)
			buf.Write([]byte{c.B, c.G, c.R, c.A})
		}
	}
	buf.Write(make([]byte, (size+31)/32*4*size))
	return buf.Bytes()
}

type resource struct {
	kind, id uint32
	data     []byte
}

// Secção .rsrc: árvore tipo -> id -> língua -> dados. Devolve também onde estão os endereços a corrigir.
func section(res []resource) ([]byte, []uint32) {
	var kinds []uint32
	byKind := map[uint32][]int{}
	for i, r := range res {
		if byKind[r.kind] == nil {
			kinds = append(kinds, r.kind)
		}
		byKind[r.kind] = append(byKind[r.kind], i)
	}
	const dir, entry, dataEntry = 16, 8, 16
	typeAt := make([]int, len(kinds))
	off := dir + entry*len(kinds)
	for k, kind := range kinds {
		typeAt[k] = off
		off += dir + entry*len(byKind[kind])
	}
	langAt := off
	dataAt := langAt + len(res)*(dir+entry)
	blobAt := make([]int, len(res))
	off = dataAt + len(res)*dataEntry
	for i, r := range res {
		off = (off + 7) &^ 7
		blobAt[i] = off
		off += len(r.data)
	}
	out := make([]byte, (off+7)&^7)
	le := binary.LittleEndian
	header := func(at, n int) { le.PutUint16(out[at+14:], uint16(n)) } // número de entradas por id
	link := func(at int, id, target uint32) {
		le.PutUint32(out[at:], id)
		le.PutUint32(out[at+4:], target)
	}
	const sub = 0x80000000
	header(0, len(kinds))
	for k, kind := range kinds {
		link(dir+entry*k, kind, sub|uint32(typeAt[k]))
		header(typeAt[k], len(byKind[kind]))
		for j, i := range byKind[kind] {
			link(typeAt[k]+dir+entry*j, res[i].id, sub|uint32(langAt+i*(dir+entry)))
		}
	}
	var fix []uint32
	for i, r := range res {
		header(langAt+i*(dir+entry), 1)
		link(langAt+i*(dir+entry)+dir, 0, uint32(dataAt+i*dataEntry))
		d := dataAt + i*dataEntry
		le.PutUint32(out[d:], uint32(blobAt[i])) // vira endereço no .exe (relocação)
		le.PutUint32(out[d+4:], uint32(len(r.data)))
		fix = append(fix, uint32(d))
		copy(out[blobAt[i]:], r.data)
	}
	return out, fix
}

func coff(sec []byte, fix []uint32) []byte {
	var buf bytes.Buffer
	put := func(v ...any) {
		for _, x := range v {
			_ = binary.Write(&buf, binary.LittleEndian, x)
		}
	}
	const rawAt = 20 + 40
	relocAt := rawAt + len(sec)
	symAt := relocAt + 10*len(fix)
	name := [8]byte{'.', 'r', 's', 'r', 'c'}
	put(uint16(0x8664), uint16(1), uint32(0), uint32(symAt), uint32(1), uint16(0), uint16(0))
	put(name, uint32(0), uint32(0), uint32(len(sec)), uint32(rawAt), uint32(relocAt), uint32(0), uint16(len(fix)), uint16(0), uint32(0x40000040))
	buf.Write(sec)
	for _, at := range fix {
		put(at, uint32(0), uint16(3)) // IMAGE_REL_AMD64_ADDR32NB
	}
	put(name, uint32(0), int16(1), uint16(0), uint8(3), uint8(0))
	put(uint32(4)) // tabela de texto vazia
	return buf.Bytes()
}

func main() {
	if len(os.Args) != 3 {
		fail(fmt.Errorf("uso: winicon icon.png saida.syso"))
	}
	f, err := os.Open(os.Args[1])
	if err != nil {
		fail(err)
	}
	defer f.Close()
	src, err := png.Decode(f)
	if err != nil {
		fail(err)
	}
	var res []resource
	var group bytes.Buffer
	put := func(v ...any) {
		for _, x := range v {
			_ = binary.Write(&group, binary.LittleEndian, x)
		}
	}
	put(uint16(0), uint16(1), uint16(len(sizes))) // GRPICONDIR
	for i, s := range sizes {
		data := encode(scale(src, s))
		res = append(res, resource{3, uint32(i + 1), data}) // RT_ICON
		put(uint8(s), uint8(s), uint8(0), uint8(0), uint16(1), uint16(32), uint32(len(data)), uint16(i+1))
	}
	res = append(res, resource{14, 1, group.Bytes()}) // RT_GROUP_ICON, id 1
	if err := os.WriteFile(os.Args[2], coff(section(res)), 0o644); err != nil {
		fail(err)
	}
}

/**
 * Mundo de física 3D. Os corpos são identificados por um número (id).
 */
export class Mundo3D {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        Mundo3DFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_mundo3d_free(ptr, 0);
    }
    /**
     * Puxa o ponto (do mundo) do corpo com uma mola até `forca` newtons. Devolve o id, para junta_puxar e remover_junta.
     * @param {number} id
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} forca
     * @param {number} rigidez
     * @param {number} amortecimento
     * @returns {number}
     */
    agarrar(id, x, y, z, forca, rigidez, amortecimento) {
        const ret = wasm.mundo3d_agarrar(this.__wbg_ptr, id, x, y, z, forca, rigidez, amortecimento);
        return ret;
    }
    /**
     * Travão do ar e do atrito interno (1/s), na velocidade e na rotação. 0: nenhum.
     * @param {number} id
     * @param {number} linear
     * @param {number} angular
     */
    amortecer(id, linear, angular) {
        wasm.mundo3d_amortecer(this.__wbg_ptr, id, linear, angular);
    }
    /**
     * Camadas: «sou» são os bits das camadas deste corpo, «choco» os das camadas com que choca. Dois corpos chocam se cada um aceitar o outro.
     * @param {number} id
     * @param {number} sou
     * @param {number} choco
     */
    camadas(id, sou, choco) {
        wasm.mundo3d_camadas(this.__wbg_ptr, id, sou, choco);
    }
    /**
     * @returns {number}
     */
    comprimento() {
        const ret = wasm.mundo3d_comprimento(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * p = [tipo, forma, x, y, z, rx, ry, rz, a, b, c, densidade, atrito, ressalto, sensor, travarRotação, ccd]
     * tipo: 0 fixo, 1 dinâmico, 2 cinemático. forma: 0 caixa (a,b,c = meias medidas), 1 bola (a = raio),
     * 2 cápsula (a = raio, b = meia altura do cilindro), 3 cilindro (a = raio, b = meia altura).
     * rx, ry, rz = eixo vezes ângulo (radianos).
     * @param {Float32Array | number[]} p
     * @returns {number}
     */
    criar(p) {
        const ptr0 = passArrayF32ToWasm0(p, wasm.__wbindgen_export);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.mundo3d_criar(this.__wbg_ptr, ptr0, len0);
        return ret >>> 0;
    }
    /**
     * p = [tipo, suporte (-1: o mundo), peça, x, y, z (ponto), ex, ey, ez (eixo), chocam, x2, y2, z2, comprimento]
     * tipo: 0 soldada, 1 dobradiça, 2 calha, 3 rótula, 4 cilíndrica (roda e desliza), 5 corda (ponto no suporte, ponto 2 na peça).
     * Devolve o id da junta, ou -1.
     * @param {Float32Array | number[]} p
     * @returns {number}
     */
    criar_junta(p) {
        const ptr0 = passArrayF32ToWasm0(p, wasm.__wbindgen_export);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.mundo3d_criar_junta(this.__wbg_ptr, ptr0, len0);
        return ret;
    }
    /**
     * Corpo fixo feito de triângulos (terrenos, cenários). vertices: x,y,z...; indices: 3 por triângulo.
     * Devolve o id, ou -1 se a malha não serve.
     * @param {Float32Array | number[]} vertices
     * @param {Uint32Array | number[]} indices
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} atrito
     * @param {number} ressalto
     * @returns {number}
     */
    criar_malha(vertices, indices, x, y, z, atrito, ressalto) {
        const val3 = +x;
        const val4 = +y;
        const val5 = +z;
        const val6 = +atrito;
        const val7 = +ressalto;
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passArrayF32ToWasm0(vertices, wasm.__wbindgen_export);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passArray32ToWasm0(indices, wasm.__wbindgen_export);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__wbindgen_export2(ptr1, len1 * 4, 4); }
            if (ptr0) { wasm.__wbindgen_export2(ptr0, len0 * 4, 4); }
            throw e;
        }
        const ret = wasm.mundo3d_criar_malha(this.__wbg_ptr, ptr0, len0, ptr1, len1, val3, val4, val5, val6, val7);
        return ret;
    }
    /**
     * Corpos da mesma equipa (1 a 31) não chocam entre si. 0: chocam com todos.
     * @param {number} id
     * @param {number} n
     */
    equipa(id, n) {
        wasm.mundo3d_equipa(this.__wbg_ptr, id, n);
    }
    /**
     * [x, y, z, qx, qy, qz, qw, vx, vy, vz, wx, wy, wz]
     * @param {number} id
     * @returns {Float32Array}
     */
    estado(id) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.mundo3d_estado(retptr, this.__wbg_ptr, id);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayF32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Eventos desde a última leitura: grupos [começou(1)/acabou(0), a, b, sensor].
     * @returns {Uint32Array}
     */
    eventos() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.mundo3d_eventos(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayU32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Força constante durante o próximo passo, no centro ou num ponto do mundo (`no_ponto`), mais um binário. Várias somam-se.
     * @param {number} id
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {boolean} no_ponto
     * @param {number} px
     * @param {number} py
     * @param {number} pz
     * @param {number} bx
     * @param {number} by
     * @param {number} bz
     */
    forca(id, x, y, z, no_ponto, px, py, pz, bx, by, bz) {
        wasm.mundo3d_forca(this.__wbg_ptr, id, x, y, z, no_ponto, px, py, pz, bx, by, bz);
    }
    /**
     * @param {number} id
     * @param {number} x
     * @param {number} y
     * @param {number} z
     */
    impulso(id, x, y, z) {
        wasm.mundo3d_impulso(this.__wbg_ptr, id, x, y, z);
    }
    /**
     * Impulso num ponto do mundo: também faz rodar.
     * @param {number} id
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} px
     * @param {number} py
     * @param {number} pz
     */
    impulso_em(id, x, y, z, px, py, pz) {
        wasm.mundo3d_impulso_em(this.__wbg_ptr, id, x, y, z, px, py, pz);
    }
    /**
     * Impulso de rotação (N·m·s), no mundo.
     * @param {number} id
     * @param {number} x
     * @param {number} y
     * @param {number} z
     */
    impulso_rodar(id, x, y, z) {
        wasm.mundo3d_impulso_rodar(this.__wbg_ptr, id, x, y, z);
    }
    /**
     * Escreve na saída as posições entre o penúltimo e o último passo (alfa 0..1).
     * @param {number} alfa
     */
    interpolar(alfa) {
        wasm.mundo3d_interpolar(this.__wbg_ptr, alfa);
    }
    /**
     * Muda o comprimento de uma corda (guincho).
     * @param {number} id
     * @param {number} l
     */
    junta_comprimento(id, l) {
        wasm.mundo3d_junta_comprimento(this.__wbg_ptr, id, l);
    }
    /**
     * A junta `id` segue razao × (junta `de`) + desvio. No Rapier é um motor forte: a força não volta para a outra.
     * @param {number} id
     * @param {number} de
     * @param {number} razao
     * @param {number} desvio
     * @returns {number}
     */
    junta_copiar(id, de, razao, desvio) {
        const ret = wasm.mundo3d_junta_copiar(this.__wbg_ptr, id, de, razao, desvio);
        return ret;
    }
    /**
     * [posição, velocidade, força do motor, força do batente, fx, fy, fz, bx, by, bz]: a força e o binário que a junta faz na peça.
     * @param {number} id
     * @returns {Float32Array}
     */
    junta_estado(id) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.mundo3d_junta_estado(retptr, this.__wbg_ptr, id);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayF32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @param {number} id
     * @param {number} min
     * @param {number} max
     */
    junta_limites(id, min, max) {
        wasm.mundo3d_junta_limites(this.__wbg_ptr, id, min, max);
    }
    /**
     * modo: 0 solto, 1 velocidade (alvo em rad/s ou m/s), 2 posição (mola para o alvo, com rigidez e amortecimento).
     * @param {number} id
     * @param {number} modo
     * @param {number} alvo
     * @param {number} forca
     * @param {number} rigidez
     * @param {number} amortecimento
     */
    junta_motor(id, modo, alvo, forca, rigidez, amortecimento) {
        wasm.mundo3d_junta_motor(this.__wbg_ptr, id, modo, alvo, forca, rigidez, amortecimento);
    }
    /**
     * @param {number} id
     * @param {number} x
     * @param {number} y
     * @param {number} z
     */
    junta_puxar(id, x, y, z) {
        wasm.mundo3d_junta_puxar(this.__wbg_ptr, id, x, y, z);
    }
    /**
     * @param {number} id
     * @returns {number}
     */
    massa(id) {
        const ret = wasm.mundo3d_massa(this.__wbg_ptr, id);
        return ret;
    }
    /**
     * Como mover_personagem, mas fica logo feito: estado() já dá o sítio novo, antes do passo.
     * @param {number} id
     * @param {number} dx
     * @param {number} dy
     * @param {number} dz
     * @param {number} dt
     * @returns {number}
     */
    mover_ja(id, dx, dy, dz, dt) {
        const ret = wasm.mundo3d_mover_ja(this.__wbg_ptr, id, dx, dy, dz, dt);
        return ret >>> 0;
    }
    /**
     * Corpo cinemático (plataforma móvel): vai para este ponto no próximo passo.
     * @param {number} id
     * @param {number} x
     * @param {number} y
     * @param {number} z
     */
    mover_para(id, x, y, z) {
        wasm.mundo3d_mover_para(this.__wbg_ptr, id, x, y, z);
    }
    /**
     * Move um personagem cinemático sem atravessar nada. Devolve 1 se está no chão, +2 se escorrega.
     * @param {number} id
     * @param {number} dx
     * @param {number} dy
     * @param {number} dz
     * @param {number} dt
     * @returns {number}
     */
    mover_personagem(id, dx, dy, dz, dt) {
        const ret = wasm.mundo3d_mover_personagem(this.__wbg_ptr, id, dx, dy, dz, dt);
        return ret >>> 0;
    }
    /**
     * @param {number} gx
     * @param {number} gy
     * @param {number} gz
     */
    constructor(gx, gy, gz) {
        const ret = wasm.mundo3d_new(gx, gy, gz);
        this.__wbg_ptr = ret;
        Mundo3DFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @param {number} dt
     */
    passo(dt) {
        wasm.mundo3d_passo(this.__wbg_ptr, dt);
    }
    /**
     * @returns {number}
     */
    ponteiro() {
        const ret = wasm.mundo3d_ponteiro(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Teletransporta (sem interpolação) e pára o corpo.
     * @param {number} id
     * @param {number} x
     * @param {number} y
     * @param {number} z
     */
    posicao(id, x, y, z) {
        wasm.mundo3d_posicao(this.__wbg_ptr, id, x, y, z);
    }
    /**
     * [id, distância, nx, ny, nz] do primeiro corpo atingido, ou vazio.
     * @param {number} ox
     * @param {number} oy
     * @param {number} oz
     * @param {number} dx
     * @param {number} dy
     * @param {number} dz
     * @param {number} max
     * @param {number} ignorar
     * @returns {Float32Array}
     */
    raio(ox, oy, oz, dx, dy, dz, max, ignorar) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.mundo3d_raio(retptr, this.__wbg_ptr, ox, oy, oz, dx, dy, dz, max, ignorar);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayF32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Como raio, só contra as camadas de «choco» e, com «fixos», só contra o que nunca se mexe.
     * @param {number} ox
     * @param {number} oy
     * @param {number} oz
     * @param {number} dx
     * @param {number} dy
     * @param {number} dz
     * @param {number} max
     * @param {number} ignorar
     * @param {number} choco
     * @param {boolean} fixos
     * @returns {Float32Array}
     */
    raio_em(ox, oy, oz, dx, dy, dz, max, ignorar, choco, fixos) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.mundo3d_raio_em(retptr, this.__wbg_ptr, ox, oy, oz, dx, dy, dz, max, ignorar, choco, fixos);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayF32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @param {number} id
     */
    remover(id) {
        wasm.mundo3d_remover(this.__wbg_ptr, id);
    }
    /**
     * @param {number} id
     */
    remover_junta(id) {
        wasm.mundo3d_remover_junta(this.__wbg_ptr, id);
    }
    /**
     * Todos os corpos que se sobrepõem a uma forma (0 caixa, 1 bola, 2 cápsula, 3 cilindro), incluindo malhas.
     * Devolve grupos de 8 floats: [id, distancia, px, py, pz, nx, ny, nz], ordenados por distância.
     * @param {number} forma
     * @param {number} px
     * @param {number} py
     * @param {number} pz
     * @param {number} rx
     * @param {number} ry
     * @param {number} rz
     * @param {number} a
     * @param {number} b
     * @param {number} c
     * @param {Uint32Array | number[]} ignorar
     * @param {number} apenas
     * @param {number} atravessa
     * @param {boolean} fixos
     * @param {boolean} sensores
     * @returns {Float32Array}
     */
    sobrepoem_forma(forma, px, py, pz, rx, ry, rz, a, b, c, ignorar, apenas, atravessa, fixos, sensores) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const val2 = +forma;
            const val3 = +px;
            const val4 = +py;
            const val5 = +pz;
            const val6 = +rx;
            const val7 = +ry;
            const val8 = +rz;
            const val9 = +a;
            const val10 = +b;
            const val11 = +c;
            const val12 = +apenas;
            const val13 = +atravessa;
            const val14 = +fixos;
            const val15 = +sensores;
            const ptr0 = passArray32ToWasm0(ignorar, wasm.__wbindgen_export);
            const len0 = WASM_VECTOR_LEN;
            wasm.mundo3d_sobrepoem_forma(retptr, this.__wbg_ptr, val2, val3, val4, val5, val6, val7, val8, val9, val10, val11, ptr0, len0, val12, val13, val14, val15);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v16 = getArrayF32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v16;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Varre uma forma (0 caixa, 1 bola, 2 cápsula, 3 cilindro) ao longo de um segmento.
     * Devolve grupos de 8 floats: [id, distancia, px, py, pz, nx, ny, nz] (1 impacto, ou vários se «todos»).
     * @param {number} forma
     * @param {number} ox
     * @param {number} oy
     * @param {number} oz
     * @param {number} rx
     * @param {number} ry
     * @param {number} rz
     * @param {number} dx
     * @param {number} dy
     * @param {number} dz
     * @param {number} max_dist
     * @param {number} a
     * @param {number} b
     * @param {number} c
     * @param {Uint32Array | number[]} ignorar
     * @param {number} apenas
     * @param {number} atravessa
     * @param {boolean} fixos
     * @param {boolean} sensores
     * @param {boolean} todos
     * @returns {Float32Array}
     */
    varrer_forma(forma, ox, oy, oz, rx, ry, rz, dx, dy, dz, max_dist, a, b, c, ignorar, apenas, atravessa, fixos, sensores, todos) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const val2 = +forma;
            const val3 = +ox;
            const val4 = +oy;
            const val5 = +oz;
            const val6 = +rx;
            const val7 = +ry;
            const val8 = +rz;
            const val9 = +dx;
            const val10 = +dy;
            const val11 = +dz;
            const val12 = +max_dist;
            const val13 = +a;
            const val14 = +b;
            const val15 = +c;
            const val16 = +apenas;
            const val17 = +atravessa;
            const val18 = +fixos;
            const val19 = +sensores;
            const val20 = +todos;
            const ptr0 = passArray32ToWasm0(ignorar, wasm.__wbindgen_export);
            const len0 = WASM_VECTOR_LEN;
            wasm.mundo3d_varrer_forma(retptr, this.__wbg_ptr, val2, val3, val4, val5, val6, val7, val8, val9, val10, val11, val12, val13, val14, val15, ptr0, len0, val16, val17, val18, val19, val20);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v21 = getArrayF32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v21;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @param {number} id
     * @param {number} vx
     * @param {number} vy
     * @param {number} vz
     */
    velocidade(id, vx, vy, vz) {
        wasm.mundo3d_velocidade(this.__wbg_ptr, id, vx, vy, vz);
    }
}
if (Symbol.dispose) Mundo3D.prototype[Symbol.dispose] = Mundo3D.prototype.free;

export class Voxel {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        VoxelFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_voxel_free(ptr, 0);
    }
    /**
     * Todas as mudanças: [x, y, z, tipo, x, y, z, tipo, ...]
     * @returns {Int32Array}
     */
    alteracoes() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.voxel_alteracoes(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayI32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Altura do chão em (x, z): o y logo acima do bloco sólido mais alto.
     * @param {number} x
     * @param {number} z
     * @returns {number}
     */
    altura(x, z) {
        const ret = wasm.voxel_altura(this.__wbg_ptr, x, z);
        return ret;
    }
    /**
     * Muda um bloco. A mudança fica guardada mesmo que o pedaço não esteja em memória.
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} t
     * @returns {boolean}
     */
    definir(x, y, z, t) {
        const ret = wasm.voxel_definir(this.__wbg_ptr, x, y, z, t);
        return ret !== 0;
    }
    /**
     * Tira da memória os blocos gerados longe de (cx, cz). As mudanças do jogador ficam.
     * @param {number} cx
     * @param {number} cz
     * @param {number} raio
     */
    descartar_longe(cx, cz, raio) {
        wasm.voxel_descartar_longe(this.__wbg_ptr, cx, cz, raio);
    }
    /**
     * Cria as malhas de um pedaço. Lê-as com malha_posicao(...) etc. Devolve o número de triângulos.
     * @param {number} cx
     * @param {number} cz
     * @returns {number}
     */
    malha(cx, cz) {
        const ret = wasm.voxel_malha(this.__wbg_ptr, cx, cz);
        return ret >>> 0;
    }
    /**
     * @param {boolean} transparente
     * @returns {Float32Array}
     */
    malha_cor(transparente) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.voxel_malha_cor(retptr, this.__wbg_ptr, transparente);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayF32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @param {boolean} transparente
     * @returns {Uint32Array}
     */
    malha_indices(transparente) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.voxel_malha_indices(retptr, this.__wbg_ptr, transparente);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayU32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * [y mínimo, y máximo] da malha.
     * @param {boolean} transparente
     * @returns {Float32Array}
     */
    malha_limites(transparente) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.voxel_malha_limites(retptr, this.__wbg_ptr, transparente);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayF32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @param {boolean} transparente
     * @returns {Float32Array}
     */
    malha_normal(transparente) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.voxel_malha_normal(retptr, this.__wbg_ptr, transparente);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayF32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @param {boolean} transparente
     * @returns {Float32Array}
     */
    malha_posicao(transparente) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.voxel_malha_posicao(retptr, this.__wbg_ptr, transparente);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayF32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Move uma caixa (posição = centro dos pés) sem atravessar blocos.
     * Devolve [x, y, z, marcas]: 1 no chão, 2 bateu no teto, 4 bateu numa parede.
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} meia
     * @param {number} alto
     * @param {number} dx
     * @param {number} dy
     * @param {number} dz
     * @returns {Float32Array}
     */
    mover(x, y, z, meia, alto, dx, dy, dz) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.voxel_mover(retptr, this.__wbg_ptr, x, y, z, meia, alto, dx, dy, dz);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayF32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * modo: 0 natural, 1 ilhas flutuantes, 2 plano
     * @param {number} semente
     * @param {number} modo
     */
    constructor(semente, modo) {
        const ret = wasm.voxel_new(semente, modo);
        this.__wbg_ptr = ret;
        VoxelFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @returns {number}
     */
    obter(x, y, z) {
        const ret = wasm.voxel_obter(this.__wbg_ptr, x, y, z);
        return ret;
    }
    /**
     * @returns {number}
     */
    pedacos_em_memoria() {
        const ret = wasm.voxel_pedacos_em_memoria(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Primeiro bloco no caminho de um raio: [x, y, z, nx, ny, nz, distância, tipo], ou vazio.
     * @param {number} ox
     * @param {number} oy
     * @param {number} oz
     * @param {number} dx
     * @param {number} dy
     * @param {number} dz
     * @param {number} max
     * @returns {Float32Array}
     */
    raio(ox, oy, oz, dx, dy, dz, max) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.voxel_raio(retptr, this.__wbg_ptr, ox, oy, oz, dx, dy, dz, max);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayF32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) Voxel.prototype[Symbol.dispose] = Voxel.prototype.free;

/**
 * Memória do WebAssembly, para o JavaScript ler as posições sem cópias.
 * @returns {any}
 */
export function memoria() {
    const ret = wasm.memoria();
    return ret;
}
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg___wbindgen_memory_e1dad68b6088a7dd: function() {
            const ret = wasm.memory;
            return ret;
        },
        __wbg___wbindgen_throw_5fdf39e2e70b75b3: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            table.set(0, undefined);
            table.set(1024, undefined);
            table.set(1025, null);
            table.set(1026, true);
            table.set(1027, false);
        },
    };
    return {
        __proto__: null,
        "./backoffice_bg.js": import0,
    };
}

const Mundo3DFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_mundo3d_free(ptr, 1));
const VoxelFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_voxel_free(ptr, 1));

function getArrayF32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayI32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getInt32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayU32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

let cachedDataViewMemory0 = null;
function getDataViewMemory0() {
    if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || (cachedDataViewMemory0.buffer.detached === undefined && cachedDataViewMemory0.buffer !== wasm.memory.buffer)) {
        cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
    }
    return cachedDataViewMemory0;
}

let cachedFloat32ArrayMemory0 = null;
function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

let cachedInt32ArrayMemory0 = null;
function getInt32ArrayMemory0() {
    if (cachedInt32ArrayMemory0 === null || cachedInt32ArrayMemory0.byteLength === 0) {
        cachedInt32ArrayMemory0 = new Int32Array(wasm.memory.buffer);
    }
    return cachedInt32ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    if (len <= 12) {
        const mem = getUint8ArrayMemory0();
        const end = ptr + len;
        let str = '';
        let i = ptr;
        for (; i + 4 <= end; i += 4) {
            const a = mem[i], b = mem[i + 1], c = mem[i + 2], d = mem[i + 3];
            if ((a | b | c | d) > 0x7F) break;
            str += String.fromCharCode(a, b, c, d);
        }
        for (; i < end; i++) {
            if (mem[i] > 0x7F) break;
            str += String.fromCharCode(mem[i]);
        }
        if (i === end) return str;
    }
    return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedUint32ArrayMemory0 = null;
function getUint32ArrayMemory0() {
    if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
        cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
    }
    return cachedUint32ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function passArray32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getUint32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArrayF32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getFloat32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(bytes) {
    numBytesDecoded += bytes.length;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
        cachedTextDecoder.decode();
        numBytesDecoded = bytes.length;
    }
    return cachedTextDecoder.decode(bytes);
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedDataViewMemory0 = null;
    cachedFloat32ArrayMemory0 = null;
    cachedInt32ArrayMemory0 = null;
    cachedUint32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

let __wbg_init_promise;
async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;
    if (__wbg_init_promise === undefined) {
        __wbg_init_promise = __wbg_init_once(module_or_path);
        __wbg_init_promise.catch(() => { __wbg_init_promise = undefined; });
    }
    return __wbg_init_promise;
}

async function __wbg_init_once(module_or_path) {

    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('backoffice_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };

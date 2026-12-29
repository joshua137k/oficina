// Tabela de conversão entre ossos do Mixamo (mixamorig:*) e os nomes padrão do Mesh2Motion/Oficina.
const MAPA = {
  Hips: "pelvis",
  Spine: "spine_01",
  Spine1: "spine_02",
  Spine2: "spine_03",
  Neck: "neck_01",
  Head: "head",
  LeftShoulder: "clavicle_l",
  LeftArm: "upperarm_l",
  LeftForeArm: "lowerarm_l",
  LeftHand: "hand_l",
  RightShoulder: "clavicle_r",
  RightArm: "upperarm_r",
  RightForeArm: "lowerarm_r",
  RightHand: "hand_r",
  LeftUpLeg: "thigh_l",
  LeftLeg: "calf_l",
  LeftFoot: "foot_l",
  LeftToeBase: "ball_l",
  RightUpLeg: "thigh_r",
  RightLeg: "calf_r",
  RightFoot: "foot_r",
  RightToeBase: "ball_r",
};

// Dedos: LeftHandThumb1 -> thumb_01_l, etc.
for (const [lado, suf] of [
  ["Left", "l"],
  ["Right", "r"],
]) {
  for (const [m, p] of [
    ["Thumb", "thumb"],
    ["Index", "index"],
    ["Middle", "middle"],
    ["Ring", "ring"],
    ["Pinky", "pinky"],
  ]) {
    for (let i = 1; i <= 4; i++) MAPA[`${lado}Hand${m}${i}`] = `${p}_0${i}_${suf}`;
  }
}

/** Limpa o prefixo `mixamorig:` (ou `mixamorig9:`). */
export function limparPrefixoMixamo(nome) {
  return String(nome ?? "").replace(/^mixamorig\d*[:_]/i, "");
}

/** Devolve o nome equivalente na Oficina, ou o nome original se não for do Mixamo. */
export function mapearMixamo(nome) {
  const limpo = limparPrefixoMixamo(nome);
  return MAPA[limpo] ?? nome;
}

/** O glTF parece usar ossos do Mixamo? */
export function ehMixamo(gltf) {
  return !!gltf?.nos?.some((n) => /^mixamorig\d*[:_]/i.test(n.nome ?? ""));
}

/**
 * Normaliza os nomes dos ossos de um glTF do Mixamo (devolve o número de ossos renomeados).
 * Não modifica nada se não for Mixamo.
 */
export function normalizarEsqueletoMixamo(gltf) {
  if (!ehMixamo(gltf)) return 0;
  let mudados = 0;
  for (const no of gltf.nos) {
    const novo = mapearMixamo(no.nome);
    if (novo !== no.nome) {
      no.nomeOriginal = no.nome;
      no.nome = novo;
      mudados++;
    }
  }
  return mudados;
}

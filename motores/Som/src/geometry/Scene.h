#pragma once
#include "Triangle.h"
#include <vector>
#include <optional>
#include <deque>
#include <memory>

namespace acoustics {

class Scene {
public:
    // A cena guarda os materiais para garantir que os ponteiros nos triângulos
    // permanecem válidos (evita dangling pointers se o utilizador passar temporários).
    //
    // ARMADILHA A EVITAR: se usares addMaterial() numa Scene e depois reatribuires
    // essa MESMA Scene (ex. `scene = Scene::makeShoeboxRoom(..., ponteiros_da_scene)`),
    // o materials_ antigo é destruído durante a atribuição ANTES/DURANTE a cópia,
    // invalidando os ponteiros que a nova geometria usa -> comportamento indefinido.
    // Padrão seguro: mantém os Material como variáveis locais fora da Scene (o exemplo
    // em main.cpp faz isto), ou usa addMaterial só quando NÃO fores reatribuir a Scene.
    const Material* addMaterial(Material mat) {
        materials_.push_back(std::make_unique<Material>(std::move(mat)));
        return materials_.back().get();
    }

    void addTriangle(const Vec3& a, const Vec3& b, const Vec3& c, const Material* mat) {
        triangles_.emplace_back(a, b, c, mat);
    }

    // Interseção com toda a geometria: devolve o hit mais próximo, se existir.
    // Implementação naive O(n) — suficiente para cenas pequenas/médias.
    // TODO (fase futura): acelerar com BVH quando a contagem de triângulos crescer.
    std::optional<HitRecord> intersect(const Ray& ray, float tMax = 1e30f) const {
        std::optional<HitRecord> closest;
        float closestT = tMax;
        for (size_t i = 0; i < triangles_.size(); ++i) {
            auto hit = triangles_[i].intersect(ray, 1e-4f, closestT);
            if (hit) {
                closestT = hit->t;
                closest = hit;
                closest->triangleIndex = static_cast<int>(i);
            }
        }
        return closest;
    }

    size_t triangleCount() const { return triangles_.size(); }

    // --- Quantidades geometricas gerais (validas para qualquer malha, nao so shoebox) ---
    // Necessarias para a formula de Sabine: RT60 = 0.161 * V / sum(area_i * alpha_i).

    float totalSurfaceArea() const {
        float total = 0.0f;
        for (const auto& tri : triangles_) total += tri.area();
        return total;
    }

    // Soma, por banda de oitava, de area_i * coeficiente_de_absorcao_i sobre todos os triangulos.
    std::array<float, kNumBands> totalAbsorptionPerBand() const {
        std::array<float, kNumBands> result{};
        for (const auto& tri : triangles_) {
            float area = tri.area();
            for (int b = 0; b < kNumBands; ++b) {
                result[b] += area * tri.material->absorption[b];
            }
        }
        return result;
    }

    // Volume delimitado pela malha, via teorema da divergencia (soma de volumes de tetraedros
    // com vertice na origem). So e correto se a malha for fechada e a orientacao dos triangulos
    // for consistente (o que se verifica em makeShoeboxRoom). abs() no fim protege contra
    // orientacao invertida.
    float enclosedVolume() const {
        float total = 0.0f;
        for (const auto& tri : triangles_) {
            total += tri.v0.dot(tri.v1.cross(tri.v2));
        }
        return std::fabs(total) / 6.0f;
    }

    // Estimativa de RT60 por banda pela formula de Sabine, usando a geometria e materiais reais
    // da cena (mais precisa do que uma media manual de absorcao, e funciona para qualquer malha).
    std::array<float, kNumBands> sabineRT60PerBand() const {
        std::array<float, kNumBands> rt60{};
        float volume = enclosedVolume();
        auto absorption = totalAbsorptionPerBand();
        for (int b = 0; b < kNumBands; ++b) {
            rt60[b] = (absorption[b] > 1e-6f) ? (0.161f * volume / absorption[b]) : 0.0f;
        }
        return rt60;
    }

    // Cria uma sala retangular ("shoebox") de dimensões width x height x depth,
    // centrada na origem no plano XZ, chão em y=0. Cada face pode ter material próprio.
    // Útil como primeiro cenário de teste (e para validar RT60 contra a fórmula de Sabine).
    static Scene makeShoeboxRoom(float width, float height, float depth,
                                  const Material* wallMat,
                                  const Material* floorMat,
                                  const Material* ceilingMat) {
        Scene scene;
        float hw = width * 0.5f, hd = depth * 0.5f;

        Vec3 p000(-hw, 0.0f, -hd), p100(hw, 0.0f, -hd);
        Vec3 p001(-hw, 0.0f, hd),  p101(hw, 0.0f, hd);
        Vec3 p010(-hw, height, -hd), p110(hw, height, -hd);
        Vec3 p011(-hw, height, hd),  p111(hw, height, hd);

        // Chão
        scene.addTriangle(p000, p100, p101, floorMat);
        scene.addTriangle(p000, p101, p001, floorMat);
        // Teto
        scene.addTriangle(p010, p111, p110, ceilingMat);
        scene.addTriangle(p010, p011, p111, ceilingMat);
        // Parede -Z
        scene.addTriangle(p000, p010, p110, wallMat);
        scene.addTriangle(p000, p110, p100, wallMat);
        // Parede +Z
        scene.addTriangle(p001, p101, p111, wallMat);
        scene.addTriangle(p001, p111, p011, wallMat);
        // Parede -X
        scene.addTriangle(p000, p001, p011, wallMat);
        scene.addTriangle(p000, p011, p010, wallMat);
        // Parede +X
        scene.addTriangle(p100, p110, p111, wallMat);
        scene.addTriangle(p100, p111, p101, wallMat);

        return scene;
    }

    // Volume e área total de superfície — necessários para a fórmula de Sabine (RT60).
    // Só válido de forma trivial para o shoebox; para malhas arbitrárias seria preciso
    // somar a área de cada triângulo e estimar volume por outra via.
    static float shoeboxVolume(float width, float height, float depth) {
        return width * height * depth;
    }
    static float shoeboxSurfaceArea(float width, float height, float depth) {
        return 2.0f * (width * height + width * depth + height * depth);
    }

private:
    std::vector<Triangle> triangles_;
    std::vector<std::unique_ptr<Material>> materials_;
};

} // namespace acoustics

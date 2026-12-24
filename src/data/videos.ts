/**
 * Vídeo de demonstração de cada exercício, pela `key` do catálogo. Quem não está aqui
 * continua com o boneco desenhado (MovementAnimation).
 *
 * Para acrescentar: salve em assets/exercicios/<key>.mp4 e inclua a linha abaixo.
 * O Metro só empacota `require` com caminho fixo, por isso a lista é escrita à mão;
 * videos.test.ts confere se arquivos, lista e catálogo batem.
 */
export const EXERCISE_VIDEO: Record<string, number> = {
  'supino-reto-barra': require('../../assets/exercicios/supino-reto-barra.mp4'),
  'supino-reto-halteres': require('../../assets/exercicios/supino-reto-halteres.mp4'),
  'supino-maquina': require('../../assets/exercicios/supino-maquina.mp4'),
  'supino-reto-smith': require('../../assets/exercicios/supino-reto-smith.mp4'),
  'supino-inclinado-barra': require('../../assets/exercicios/supino-inclinado-barra.mp4'),
  'supino-inclinado-halteres': require('../../assets/exercicios/supino-inclinado-halteres.mp4'),
  'supino-inclinado-maquina': require('../../assets/exercicios/supino-inclinado-maquina.mp4'),
  'supino-inclinado-smith': require('../../assets/exercicios/supino-inclinado-smith.mp4'),
  'supino-declinado-halteres': require('../../assets/exercicios/supino-declinado-halteres.mp4'),
  'supino-declinado-barra': require('../../assets/exercicios/supino-declinado-barra.mp4'),
  'peck-deck': require('../../assets/exercicios/peck-deck.mp4'),
  'crucifixo-reto-halteres': require('../../assets/exercicios/crucifixo-reto-halteres.mp4'),
};

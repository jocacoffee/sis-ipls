/**
 * Objetivos de Desenvolvimento Sustentável (ODS, Agenda 2030 da ONU) relacionados a cada Tema do
 * PLS (Res. CNJ 400/2021). A correspondência é do iPLS, pelo assunto de cada tema e pelas metas dos
 * ODS (ex.: 12.7, compras públicas sustentáveis); o CNJ não publica um mapa oficial tema × ODS.
 */
export interface ODS {
  number: number;
  /** Nome oficial em português (Nações Unidas Brasil). */
  name: string;
  /** Cor oficial do ODS (guia de identidade visual da ONU), em RGB. */
  rgb: [number, number, number];
}

export const ODS_LIST: Record<number, ODS> = {
  1: { number: 1, name: 'Erradicação da pobreza', rgb: [229, 36, 59] },
  2: { number: 2, name: 'Fome zero e agricultura sustentável', rgb: [221, 166, 58] },
  3: { number: 3, name: 'Saúde e bem-estar', rgb: [76, 159, 56] },
  4: { number: 4, name: 'Educação de qualidade', rgb: [197, 25, 45] },
  5: { number: 5, name: 'Igualdade de gênero', rgb: [255, 58, 33] },
  6: { number: 6, name: 'Água potável e saneamento', rgb: [38, 189, 226] },
  7: { number: 7, name: 'Energia limpa e acessível', rgb: [252, 195, 11] },
  8: { number: 8, name: 'Trabalho decente e crescimento econômico', rgb: [162, 25, 66] },
  9: { number: 9, name: 'Indústria, inovação e infraestrutura', rgb: [253, 105, 37] },
  10: { number: 10, name: 'Redução das desigualdades', rgb: [221, 19, 103] },
  11: { number: 11, name: 'Cidades e comunidades sustentáveis', rgb: [253, 157, 36] },
  12: { number: 12, name: 'Consumo e produção responsáveis', rgb: [191, 139, 46] },
  13: { number: 13, name: 'Ação contra a mudança global do clima', rgb: [63, 126, 68] },
  14: { number: 14, name: 'Vida na água', rgb: [10, 151, 217] },
  15: { number: 15, name: 'Vida terrestre', rgb: [86, 192, 43] },
  16: { number: 16, name: 'Paz, justiça e instituições eficazes', rgb: [0, 104, 157] },
  17: { number: 17, name: 'Parcerias e meios de implementação', rgb: [25, 72, 106] }
};

/** ODS buscados por tema (código do tema → números dos ODS, do principal ao secundário). */
export const THEME_ODS: Record<string, number[]> = {
  '1': [16, 8], // Variáveis Gerais: gestão eficiente da instituição e da força de trabalho
  '2': [12, 15], // Papel: consumo responsável; menos pressão sobre florestas
  '3': [12, 14], // Copos descartáveis: menos plástico de uso único
  '4': [12, 14], // Água envasada: embalagens descartáveis
  '5': [12], // Impressão
  '6': [7, 13], // Energia elétrica: eficiência e fontes renováveis
  '7': [6], // Água e esgoto
  '8': [12, 11], // Gestão de resíduos: reciclagem e destinação adequada (12.5)
  '9': [9, 11], // Reformas e construções: infraestrutura sustentável
  '10': [12, 3], // Limpeza: produtos menos tóxicos e saúde
  '11': [16], // Vigilância: segurança institucional
  '12': [9, 12], // Telefonia
  '13': [11, 13], // Veículos: mobilidade e emissões
  '14': [7, 13], // Combustível
  '15': [8], // Apoio ao serviço administrativo: trabalho decente nos contratos
  '16': [12, 16], // Aquisições e contratações: compras públicas sustentáveis (12.7)
  '17': [3, 8], // Qualidade de vida
  '18': [4, 12], // Capacitação em sustentabilidade (12.8, 4.7)
  '19': [5, 10], // Equidade e diversidade
  '20': [13, 7], // Programa Justiça Carbono Zero
  '21': [9, 16] // Novas tecnologias
};

export const odsForTheme = (code: string): ODS[] => (THEME_ODS[code] || []).map(n => ODS_LIST[n]);

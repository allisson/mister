/** Invented clubs in real cities. Each name was searched on the web to avoid existing clubs. */

// States that have a club, by their official two-letter code.
export const regions = {
  SP: { name: "São Paulo", timeZone: "America/Sao_Paulo" },
  RJ: { name: "Rio de Janeiro", timeZone: "America/Sao_Paulo" },
  MG: { name: "Minas Gerais", timeZone: "America/Sao_Paulo" },
  ES: { name: "Espírito Santo", timeZone: "America/Sao_Paulo" },
  RS: { name: "Rio Grande do Sul", timeZone: "America/Sao_Paulo" },
  PR: { name: "Paraná", timeZone: "America/Sao_Paulo" },
  SC: { name: "Santa Catarina", timeZone: "America/Sao_Paulo" },
  BA: { name: "Bahia", timeZone: "America/Bahia" },
  PE: { name: "Pernambuco", timeZone: "America/Recife" },
  CE: { name: "Ceará", timeZone: "America/Fortaleza" },
  RN: { name: "Rio Grande do Norte", timeZone: "America/Fortaleza" },
  MA: { name: "Maranhão", timeZone: "America/Fortaleza" },
  GO: { name: "Goiás", timeZone: "America/Sao_Paulo" },
  MT: { name: "Mato Grosso", timeZone: "America/Cuiaba" },
  AM: { name: "Amazonas", timeZone: "America/Manaus" },
};

type ClubSeed = {
  name: string;
  city: string;
  region: keyof typeof regions;
  colors: [string, string];
  stadium: string;
  capacity: number;
  supporters: number;
  /** Average ability of the squad, on the 100 to 2000 scale. */
  strength: number;
};

function club(
  name: string,
  city: string,
  region: keyof typeof regions,
  colors: [string, string],
  stadium: string,
  capacity: number,
  supporters: number,
  strength: number,
): ClubSeed {
  return { name, city, region, colors, stadium, capacity, supporters, strength };
}

// The position in this list gives the club's ID. Add new clubs at the end.
// biome-ignore format: one club per line reads as a table
export const clubs: readonly ClubSeed[] = [
  club("Anhangabaú Futebol Clube", "São Paulo", "SP", ["#7A1F2B", "#F2E8D5"], "Estádio do Viaduto", 42_000, 4_100_000, 1420),
  club("Jequitibá Esporte Clube", "Campinas", "SP", ["#1E6B3A", "#F4F4F4"], "Estádio Mata Antiga", 24_000, 620_000, 1290),
  club("Cafezal Esporte Clube", "Ribeirão Preto", "SP", ["#5B3A1E", "#F2C230"], "Estádio Terra Roxa", 19_000, 280_000, 1180),
  club("Corcovado Futebol Clube", "Rio de Janeiro", "RJ", ["#0B5FA5", "#FFFFFF"], "Arena da Encosta", 46_000, 5_200_000, 1430),
  club("Enseada Atlético Clube", "Niterói", "RJ", ["#00857C", "#F7D154"], "Estádio da Maré Alta", 17_000, 310_000, 1210),
  club("Serra do Curral Esporte Clube", "Belo Horizonte", "MG", ["#2B2D6E", "#E8A33D"], "Estádio do Minério", 39_000, 3_000_000, 1390),
  club("Buriti Esporte Clube", "Uberlândia", "MG", ["#4C8C2B", "#1A1A1A"], "Estádio das Veredas", 18_000, 230_000, 1170),
  club("Penedo Futebol Clube", "Vitória", "ES", ["#D9480F", "#FFFFFF"], "Estádio da Pedra", 14_000, 190_000, 1130),
  club("Minuano Futebol Clube", "Porto Alegre", "RS", ["#0E4D64", "#F25C54"], "Estádio do Vento Sul", 41_000, 3_300_000, 1400),
  club("Vinhedos Esporte Clube", "Caxias do Sul", "RS", ["#5A189A", "#FFFFFF"], "Estádio da Vindima", 20_000, 340_000, 1200),
  club("Neblina Esporte Clube", "Curitiba", "PR", ["#6C757D", "#C1121F"], "Arena do Planalto Frio", 30_000, 1_100_000, 1310),
  club("Ilhéu Futebol Clube", "Florianópolis", "SC", ["#0077B6", "#FFB703"], "Estádio da Restinga", 17_000, 330_000, 1190),
  club("Farol da Barra Esporte Clube", "Salvador", "BA", ["#C1121F", "#FFFFFF"], "Estádio do Dendê", 35_000, 2_200_000, 1300),
  club("Arrecifes Futebol Clube", "Recife", "PE", ["#E4572E", "#17324D"], "Estádio das Pontes", 33_000, 1_900_000, 1320),
  club("Jangadeiros Esporte Clube", "Fortaleza", "CE", ["#F4A261", "#1D3557"], "Estádio Vela Branca", 32_000, 1_600_000, 1280),
  club("Cajueiro Futebol Clube", "Natal", "RN", ["#B5179E", "#FFD166"], "Estádio Sombra Larga", 15_000, 260_000, 1110),
  club("Azulejos Esporte Clube", "São Luís", "MA", ["#1D4ED8", "#FFFFFF"], "Estádio dos Sobrados", 16_000, 270_000, 1100),
  club("Ipê Goiano Esporte Clube", "Goiânia", "GO", ["#F2B705", "#1B4332"], "Estádio Flor do Cerrado", 23_000, 690_000, 1290),
  club("Tuiuiú Esporte Clube", "Cuiabá", "MT", ["#111111", "#D62828"], "Arena das Cheias", 21_000, 300_000, 1220),
  club("Vitória-Régia Futebol Clube", "Manaus", "AM", ["#2D6A4F", "#FFAFCC"], "Estádio do Igarapé", 18_000, 350_000, 1090),
];

/** Pairs of positions in `clubs`, counted from 1 as in the IDs. */
export const rivalries: readonly (readonly [number, number])[] = [
  [1, 2],
  [1, 4],
  [2, 3],
  [4, 5],
  [6, 7],
  [9, 10],
  [11, 12],
  [13, 14],
  [15, 16],
  [18, 19],
];

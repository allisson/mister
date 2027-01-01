import { nextInteger, type RandomState } from "@mister/core";

// Common names, combined at random. A match with a real person is a coincidence.
const firstNames = (
  "Abel Ademir Adriano Aílton Alan Alex Anderson André Antônio Arthur Augusto Bernardo Breno Caíque " +
  "Carlos César Cícero Cláudio Cristian Davi Denílson Diego Diogo Edson Eduardo Elias Emerson Enzo " +
  "Erick Fabiano Fábio Felipe Fernando Flávio Francisco Geovane Gilberto Guilherme Gustavo Heitor " +
  "Henrique Hugo Igor Isaac Ítalo Ivan Jair Jean João Joaquim Jonas Jorge José Júlio Kauã Kléber " +
  "Leandro Leonardo Luciano Marcelo Márcio Marcos Mateus Maurício Miguel Moisés Nathan Nélson " +
  "Otávio Patrick Paulo Rafael Ramon Raul Renan Ricardo Robson Rodrigo Rogério Samuel Sérgio " +
  "Tales Tiago Tomás Ulisses Valdir Vicente Vinícius Vítor Wagner Wallace Wesley William Yago Yuri"
).split(" ");

const surnames = (
  "Abreu Aguiar Alencar Amaral Amorim Andrade Antunes Aquino Aragão Assunção Azevedo Bandeira " +
  "Barbosa Barreto Bastos Batista Benevides Bezerra Bittencourt Borges Brandão Brito Bueno Cabral " +
  "Camargo Campos Cardoso Carneiro Carvalho Castilho Cavalcante Chaves Coelho Cordeiro Correia " +
  "Coutinho Cunha Damasceno Dantas Dias Diniz Dourado Duarte Esteves Evangelista Falcão Farias " +
  "Figueiredo Fonseca Fontes França Freitas Furtado Galvão Garcia Godoy Gouveia Guedes Lacerda " +
  "Leal Leite Lemos Linhares Lobato Macedo Machado Maciel Maia Marinho Marques Matos Medeiros " +
  "Meireles Melo Mendonça Menezes Mesquita Miranda Monteiro Moraes Moreira Mota Nascimento Navarro " +
  "Neves Nogueira Novaes Pacheco Paiva Peixoto Pessoa Pimentel Pinheiro Pires Pontes Portela Prado " +
  "Queiroz Ramalho Rangel Rezende Rocha Sales Sampaio Saraiva Siqueira Soares Tavares Teixeira " +
  "Toledo Torres Trindade Vargas Vasconcelos Veloso Viana Vidal Vilela Xavier"
).split(" ");

const nicknames = (
  "Alemãozinho Baiaco Balinha Baré Batatinha Bicudo Bituca Bolacha Branquinho Buiú Cabrinha Cajá " +
  "Canário Capixaba Caxambu Chumbinho Cigano Coquinho Curió Dentinho Dodô Esquerdinha Faísca " +
  "Farinha Feijão Ferrugem Foguinho Formiga Fubá Gaguinho Gaúcho Grilo Jabuti Jacaré Joca Juca " +
  "Juninho Lambari Leco Lico Lula Macaé Magrão Maguila Mandioca Maranhão Marujo Mineirinho Mosquito " +
  "Nando Neco Nenê Paçoca Palito Pardal Parazinho Paulistinha Peixinho Peninha Pezão Picolé Pingo " +
  "Pipoca Pirulito Pitanga Potiguar Quiabo Quinho Rapadura Sabiá Sanfona Sapinho Serginho Siri " +
  "Soneca Tatu Teco Tico Tigrinho Tinga Tiquinho Toninho Torrada Tripa Tucano Uchoa Vaguinho " +
  "Vareta Xodó Zeca Zelão Zezinho Ziquinha"
).split(" ");

function pick(random: RandomState, list: readonly string[]): string {
  return list[nextInteger(random, 0, list.length - 1)] as string;
}

/** Draws a name that is not in `taken` and adds it there. About one in five is a single name. */
export function drawName(random: RandomState, taken: Set<string>): string {
  for (;;) {
    const name =
      nextInteger(random, 1, 5) === 1
        ? pick(random, nextInteger(random, 0, 1) === 0 ? firstNames : nicknames)
        : `${pick(random, firstNames)} ${pick(random, surnames)}`;
    if (taken.has(name)) continue;
    taken.add(name);
    return name;
  }
}

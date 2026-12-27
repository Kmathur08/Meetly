import {bingo} from "./bingo.js";
import {dotsAndBoxes} from "./dotsAndBoxes.js";
import {fenceRace} from "./fenceRace.js";
import {lastKeeper} from "./lastKeeper.js";
import {ticTacToe, vanishingTicTacToe} from "./ticTacToe.js";
import {wordSearch} from "./wordSearch.js";

export const GAMES = Object.fromEntries(
    [bingo, ticTacToe, vanishingTicTacToe, dotsAndBoxes, fenceRace, lastKeeper, wordSearch].map((game) => [game.id, game])
);

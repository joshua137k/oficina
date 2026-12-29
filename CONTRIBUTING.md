# Contributing

You can write issues and pull requests in English or in Portuguese.

## Report a problem

Open an issue and tell us:

1. what you did, step by step;
2. what you expected and what happened;
3. your system, your browser and your graphics card;
4. what «Saída» (output) shows, at the bottom of the editor.

A small project that shows the problem helps a lot. Do not send keys, passwords or files that are not yours.

## Change the code

1. Fork the repository and make a branch for that one change.
2. Change one thing at a time.
3. Run the tests of the part you touched. They are in `testes/` and run one by one: `node testes/testar-editor.mjs`. They need Chrome or Edge.
4. Open a pull request. Say what you tested and what you did not test.

If the change is big, talk about it in an issue first.

## The rule of the engine

The engine gives what is generic. What belongs to one game (a vehicle, a boss, a health bar) is programmed in that game.

New things must not break existing games: they come in as an option, turned off.

## How the code is written

- In Portuguese, with whole words as names.
- One statement per line, up to 120 characters, well indented.
- Types in JSDoc (`@param`, `@returns`).
- Functions up to 60 lines and files up to 500.
- No new dependencies: the editor and the engine run with only Node.js and the browser.
- Every new engine function goes into `motores/GameEngine/docs/GUIA.md`.

## If you change the Rust code

`motores/GameEngine/rust` and `motores/Fisica/nucleo` come already compiled, in `programa/nucleo/pronto`.
After you change them, run `node programa/nucleo/semear.mjs`. It needs [Rust](https://rustup.rs).

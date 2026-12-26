# BuildBanyan playground

Choose a team of agents, run them on a small project and watch the board.

```bash
npm start        # then open the address it prints
```

- **Practice agents** need no key. They are not an AI: they give prepared answers. The board, the Manager that hands out the cards and the tests are the real ones.
- **Your own models** need a key from a model service. The key stays in the memory of this program. It is sent only to the service you choose.
- The agents write into `my-project`. Every run starts that folder again.

This folder is built from [`playground/`](https://github.com/stitaP/buildbanyan/tree/main/playground) in the main repository. `harness.mjs` is the harness as one file.

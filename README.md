# BuildBanyan playground

This is the BuildBanyan app itself, with two sample boards ready to build.

```bash
npm start        # then open the Swarm Live address it prints
```

1. In StackBlitz, choose **Open BuildBanyan in its own window** at the top of the app.
2. Choose **Start Swarm** and watch the agents build the tip calculator.
3. Pick **Habit tracker** in the Board list for a second run, or open **BuildBanyan Chat** to see the rest of the app.

- The three **practice** agents need no key. They are not an AI: they give prepared answers. The app, the Manager that hands out the cards and the tests are the real ones.
- To use real models, add your own key in the app. In StackBlitz the key is kept inside your browser tab's project. Use a key with a spending limit, and delete it when you are done.
- The agents write into `my-project`. Every start creates that folder again.

Built from [`playground/`](https://github.com/stitaP/buildbanyan/tree/main/playground) in the main repository. `harness.mjs` is the harness as one file; `ui` holds the app's own screens.

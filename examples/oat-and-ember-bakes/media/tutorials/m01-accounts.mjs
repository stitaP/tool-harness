import { titleCard } from "./lib.mjs";
import { MB, demoSignIn, tabTo, accounts, PEOPLE } from "./mcommon.mjs";
const S = "Oat & Ember Team app", N = 7;
export default {
  id: "m01-team-app-accounts", url: `${MB}/m/?frame`, setup: (p) => demoSignIn(p, null), onDialog: () => "accept",
  steps: [
    { say: "Welcome to the Oat and Ember team app. Every team uses the same app on their phone, and each person sees the app for their own team. In this first video: how to register, how the owner approves people, and how to install the app.",
      do: (h) => h.title(titleCard(1, "Accounts and the team app", "Register, get approved by the owner, sign in, and install the app on your phone", ["Register", "Owner approval", "Sign in", "Teams", "Install"], S, N)) },
    { cap: "Open the app · choose <b>Register</b>", say: "Open the app on your phone, and choose register.",
      do: async (h) => { await h.title(null); await h.click("#segUp", { after: 900 }); } },
    { cap: "Name · mobile or email · password · <b>your team</b>", say: "Enter your name, your mobile number or email, and a password of at least eight characters. Then choose your team. Here, a new person joins the sales team.",
      do: async (h) => { await h.type("#aName", "Meera (sales)", { delay: 60 }); await h.type("#aLogin", "9000000199", { delay: 60 }); await h.type("#aPass", "practice-only-1", { delay: 40 }); await h.select("#aRole", "sales"); } },
    { cap: "<b>Create account</b> → it waits for the owner", say: "Press create account. The account now waits for the owner's approval, so nobody can give themselves access to finance or other teams.",
      do: async (h) => { await h.click("#aGo", { after: 2600 }); await h.click("#sheet .btn", { after: 800 }); } },
    { cap: "The owner signs in", say: "Now the owner signs in, with their own login and password.",
      do: async (h) => { await h.type("#aLogin", PEOPLE.owner.login, { delay: 35 }); await h.type("#aPass", accounts().owner, { delay: 30 }); await h.click("#aGo", { after: 1800 }); } },
    { cap: "Owner <b>Home</b>: orders, payments, refunds and <b>accounts to approve</b>", say: "The owner's home shows orders, payments, refunds waiting, and accounts waiting for approval.",
      do: async (h) => { await h.point(".kpis", { ms: 2200 }); await h.unring(); } },
    { cap: "<b>People</b> → check the team → <b>Approve</b>", say: "Open people. Meera is waiting for approval. Check the team in the list, and press approve. Meera can now sign in, and sees only the sales app.",
      do: async (h) => { await tabTo(h, "people"); await h.scroll("#app", 900); await h.click("[data-on]", { after: 1600 }); } },
    { cap: "<b>Save role</b> moves someone to another team · <b>Switch off</b> blocks them", say: "Save role moves someone to another team. Switch off blocks an account at once, for example when someone leaves. It asks you to confirm first.",
      do: async (h) => { await h.point("[data-ur]", { ms: 1400 }); await h.point("[data-off]", { ms: 1400 }); await h.unring(); } },
    { cap: "<b>Teams</b>: open any team's app", say: "Teams lets the owner open any team's app, to see exactly what that team sees. Here, the delivery team. The owner button at the top goes back.",
      do: async (h) => { await h.scroll("#app", -2000); await tabTo(h, "teams"); await h.click('[data-as="delivery"]', { after: 1800 }); await h.click("#back", { after: 1200 }); } },
    { cap: "<b>Sign out</b> · install it like an app", say: "Sign out at the top right. On Android, the install button, or the browser menu's add to home screen, puts the app on your phone like any other app. On an iPhone, use share, then add to home screen. Next: the sales team app.",
      do: async (h) => { await h.click("#out", { after: 1800 }); } },
  ],
};

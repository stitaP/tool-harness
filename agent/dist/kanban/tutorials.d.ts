import type { Card, NewCard } from "./board.js";
export declare const TUTORIAL_SECTION = "tutorials";
export interface TutorialPlanOpts {
    minDone?: number;
    maxVideos?: number;
}
/** Does the project have pages a user opens in a browser? (an index.html outside node_modules, up to 4 folders deep) */
export declare function hasWebUi(dir: string, depth?: number): boolean;
/** The app's name: the title of its design doc (design/*.md, "# GridSight: …" → GridSight), else the folder name. */
export declare function appNameOf(project: string): string;
export declare const slugOf: (t: string) => string;
/**
 * The tutorial cards for a finished board, or [] when it needs none: already has them, too small to be a major app
 * (fewer than `minDone` done stories), or no web UI. Pure: the caller creates the cards.
 */
export declare function planTutorials(cards: Card[], project: string, app: string, o?: TutorialPlanOpts): {
    epic: NewCard;
    stories: NewCard[];
} | null;
/** Create the tutorial cards on the active board. Returns the new story keys ([] when none were needed). */
export declare function addTutorialCards(K: {
    list(): Card[];
    create(p: NewCard): Card;
}, project: string, app: string, o?: TutorialPlanOpts): string[];

import { clock } from "../scripts/client.ts";
import branches from "./branches.json" with { type: "json" };

/** What each building looks like and why. Facts (address, hours) stay in branches.json. */
const looks: Record<
  string,
  { title: string; line: string; story: string[]; img: string; w: number; h: number; alt: string }
> = {
  "los-banos": {
    title: "The first corner",
    line: "A heavy concrete corner over a long window counter. Every other place starts from this one.",
    story: [
      "Black and grey letters on raw concrete, a deep shade over the glass, and a wooden counter that faces the road.",
      "It opened in 2022 and has since closed. The coffee photos and clips on this site are from here. The room above is imagined.",
    ],
    img: "sign",
    w: 1080,
    h: 810,
    alt: "Common-Grounds Café sign on the raw concrete corner of the real building",
  },
  maginhawa: {
    title: "The wall that makes room",
    line: "The front bows inward, and the pavement gets a bench that anybody can use.",
    story: [
      "Same concrete, same letters, same window counter. Here the whole front wall curves back from the street.",
      "The space it gives up becomes a long bench outside. You do not have to order anything to sit on it.",
    ],
    img: "model-maginhawa",
    w: 1080,
    h: 576,
    alt: "Scale model of the Maginhawa branch: a concrete front that curves inward behind a long bench on the street",
  },
  bgc: {
    title: "The round one",
    line: "A low concrete drum between straight towers. The counter goes all the way around.",
    story: [
      "Everything around it is tall and square, so this one is low and round.",
      "The bar sits in the middle and the window counter circles it. Nobody gets the back of the room, because there is no back.",
    ],
    img: "model-bgc",
    w: 1080,
    h: 785,
    alt: "Scale model of the BGC branch: a low round concrete building with a wooden counter around it, between plain towers",
  },
  tagaytay: {
    title: "The roof that lifts",
    line: "One long room on the ridge. The roof curls up on the lake side and lets the view in.",
    story: [
      "The heavy concrete edge from Los Baños runs the full length here, then turns up like a page in the wind.",
      "It opens an hour earlier than the others, for people who drove up in the dark.",
    ],
    img: "model-tagaytay",
    w: 1080,
    h: 661,
    alt: "Scale model of the Tagaytay branch: a long concrete room on a stepped ridge above the water, its roof curling upward",
  },
};
const hour = (t: string) => clock(t).replace(":00", "");
export const places = branches.map((b) => ({
  ...b,
  ...looks[b.id],
  hoursText: `${hour(b.hours.open)} to ${hour(b.hours.close)}`,
}));
export type Place = (typeof places)[number];

/** The place a page is about, from ?branch=. Without one, the first cafe. */
export const placeFrom = (url: URL) =>
  places.find((p) => p.id === url.searchParams.get("branch")) ?? places[0];

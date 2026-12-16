/**
 * Made-up numbers for the Google Analytics screen, until the store has a website to measure.
 * Replace this file with a call to the API once it reads Google's Data API.
 */
export interface SampleDay { date: string; visits: number; views: number; purchases: number }

/** Oldest day first: visits, page views and purchases. The dates move along, so the last one is always today. */
const DAYS: [number, number, number][] = [
  [182, 601, 4], [175, 560, 3], [191, 630, 5], [204, 694, 5], [236, 826, 7], [281, 1012, 8], [262, 917, 7],
  [196, 647, 4], [188, 620, 5], [207, 704, 5], [215, 731, 6], [251, 904, 7], [302, 1087, 9], [279, 977, 8],
  [208, 686, 5], [201, 663, 4], [219, 745, 6], [232, 812, 6], [268, 965, 8], [321, 1188, 10], [294, 1058, 8],
  [224, 762, 6], [216, 713, 5], [238, 833, 7], [247, 865, 7], [289, 1069, 9], [348, 1322, 11], [317, 1173, 10],
];

export function sampleDays(): SampleDay[] {
  const now = new Date();
  return DAYS.map(([visits, views, purchases], i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (DAYS.length - 1 - i));
    const date = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    return { date, visits, views, purchases };
  });
}

/** Parts of the whole, in percent. Each list adds up to 100. */
export const SOURCES = [
  { label: "Google search", percent: 42 },
  { label: "Social media", percent: 24 },
  { label: "Typed the address", percent: 18 },
  { label: "Email", percent: 10 },
  { label: "Other websites", percent: 6 },
];
export const DEVICES = [
  { label: "Phone", percent: 68 },
  { label: "Computer", percent: 27 },
  { label: "Tablet", percent: 5 },
];
export const PAGES = [
  { label: "Home page", percent: 31 },
  { label: "Product pages", percent: 29 },
  { label: "Category pages", percent: 19 },
  { label: "Cart and checkout", percent: 9 },
  { label: "Blog", percent: 7 },
  { label: "Other pages", percent: 5 },
];

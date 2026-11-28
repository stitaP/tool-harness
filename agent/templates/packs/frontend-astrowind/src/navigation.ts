// Navigation from the CMS pages (stitaP site pack): one header link per page, in page order.
import { esc, getPages, getSite, pageHref } from './lib/cms';

const pages = await getPages();
const site = await getSite();
const links = pages.filter((p) => p.nav).map((p) => ({ text: p.nav, href: pageHref(p.file) }));

export const headerData = { links, actions: [] };

export const footerData = {
  links: [{ title: esc(site.name), links: links.map((l) => ({ ...l, text: esc(l.text) })) }],
  secondaryLinks: [],
  socialLinks: [],
  footNote: esc(site.footNote ?? `${site.name}. Content gathered from cited sources and checked before publishing.`),
};

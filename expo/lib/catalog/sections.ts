// Lets search reach subcategories. Mirrors the website's src/lib/subcategory-search.ts: change both together.

export interface SearchSection {
  id: string;
  category_name: string;
  group_name: string;
  name: string;
  image_url: string | null;
}

/** A word that names more sections than this is too vague to narrow anything, so it is left to the product text. */
export const SECTION_MATCH_CAP = 40;

const has = (text: string, term: string) => text.toLowerCase().includes(term);

/** For each search word, the ids of the sections whose name or group contains it. */
export function sectionIdsByTerm(terms: string[], sections: SearchSection[]): string[][] {
  return terms.map((term) => {
    const ids = sections.filter((s) => has(s.name, term) || has(s.group_name, term)).map((s) => s.id);
    return ids.length > SECTION_MATCH_CAP ? [] : ids;
  });
}

/** Sections to offer as shortcuts: every word appears in the section's name or group; name matches come first. */
export function matchingSections(terms: string[], sections: SearchSection[], limit = 8): SearchSection[] {
  if (!terms.length || terms.join("").length < 2) return [];
  const scored: { section: SearchSection; score: number }[] = [];
  for (const section of sections) {
    let score = 0;
    let all = true;
    for (const term of terms) {
      if (has(section.name, term)) score += section.name.toLowerCase().startsWith(term) ? 3 : 2;
      else if (has(section.group_name, term)) score += 1;
      else {
        all = false;
        break;
      }
    }
    if (all) scored.push({ section, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.section.name.localeCompare(b.section.name))
    .slice(0, limit)
    .map((x) => x.section);
}

import catalog from '../../data/course-c02.json';

// These labels identify the already verified API's course context. They never
// resolve an alias, recommend a lemma, or substitute for its live Lean type.
const sectionsByName = new Map(catalog.apis.map(api => [api.name, api.sections]));
export function courseSectionsForApi(canonicalName: string): string[] | undefined {
  const sections = sectionsByName.get(canonicalName);
  return sections?.filter(section => /^C02S0[12]$/.test(section));
}

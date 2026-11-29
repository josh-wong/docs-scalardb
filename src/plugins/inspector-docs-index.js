const { mkdir, readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');

module.exports = function inspectorDocsIndex({ siteConfig, siteDir, i18n }) {
  return {
    name: 'inspector-docs-index',
    async postBuild({ outDir }) {
      if (i18n.currentLocale !== i18n.defaultLocale) return;
      const [, { docs }] = siteConfig.presets.find(preset =>
        Array.isArray(preset) && preset[0] === 'classic');
      const archives = JSON.parse(await readFile(path.join(siteDir, 'versions.json'), 'utf8'));
      const currentMinor = docs.versions[docs.lastVersion].label;
      const routes = {};
      for (const key of new Set(['current', ...archives])) {
        const { label, path: segment } = docs.versions[key];
        if (!/^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/.test(label) ||
            segment !== (key === docs.lastVersion ? 'latest' : label) || Object.hasOwn(routes, label)) {
          throw new Error(`Invalid Inspector documentation route for ${key}`);
        }
        routes[label] = `/docs/${segment}/`;
      }
      const directory = path.join(outDir, 'inspector');
      await mkdir(directory, { recursive: true });
      await writeFile(path.join(directory, 'docs-index.json'),
        JSON.stringify({ schema: 1, currentMinor, routes }, null, 2) + '\n');
    },
  };
};

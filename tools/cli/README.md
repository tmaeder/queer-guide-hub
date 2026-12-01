# Queer Guide CLI

Official, dependency-free Node.js 22+ CLI for anonymous public guide pages and live LGBTQ+ search.

The standalone CLI is available now. npm publication is pending registry access.

```sh
curl -fsS https://queer.guide/cli.mjs -o queer-guide.mjs
node queer-guide.mjs pages --prefix travel --json
node queer-guide.mjs page home --json
node queer-guide.mjs search "Zurich" --json
```

After registry publication:

```sh
npx queer-guide-cli pages --json
npm install --global queer-guide-cli
queer-guide search "Zurich" --json
```

Use `--help` for commands. Success exits 0; errors exit 1 and write to stderr. `--json` preserves service JSON and emits structured errors. Public reads need no account or API key. No member sign-in or writes are supported.

[CLI documentation](https://queer.guide/cli) · [API documentation](https://queer.guide/docs) · [MCP server](https://queer.guide/mcp)

## Release

`npm pack` runs prepack to copy the tested standalone CLI from `public/cli.mjs`. Publish this directory with `npm publish --access public` from an authorized npm account. Package and standalone versions must match. The tarball contains only the executable, this README and package metadata.

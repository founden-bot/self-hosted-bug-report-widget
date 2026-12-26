# Help-Center & Release-Notes Screenshot Workflow (Intercom, Zendesk, Notion, ReadMe, GitHub Docs)

Keep product documentation and changelog screenshots uniform across every writer and release without paying recurring per-seat SaaS fees.

## 1. Standardize Canvas Width & Framing
- **Intercom / Zendesk / Help Scout**: 1440px (2x Retina) with consistent padding and subtle rounded frame
- **Notion / ReadMe / Mintlify / GitHub Docs**: Export matching `-light.png` and `-dark.png` variants with identical crops and numbered 1-2-3 callouts

## 2. Drop-In Light/Dark Docs Embed (`<picture>`)

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./settings-billing-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="./settings-billing-light.png" />
  <img alt="Billing settings screen with step 1-2-3 callouts" src="./settings-billing-light.png" width="720" />
</picture>
```

## 3. Redact Before Publishing
- Never use plain Gaussian blur or standard mosaic on customer emails, API tokens, or card numbers (short strings can be recovered programmatically).
- Use irreversible solid blackout or synthetic pixel replacement, and run a leak check on exported PNGs and PDFs.

## Tools (100% Local, Zero Cloud Uploads)
- **Browser Docs & Release-Notes Studio (Light + Dark export)**: https://snapapp.im/docs-screenshots
- **Interactive Bug-Report & PR Annotator**: https://snapapp.im/pr-bug-screenshots
- **Copy-Paste Template Gallery (Jira, Linear, Notion, GitHub)**: https://snapapp.im/templates
- **Mac Team Licences (5 Macs $149 / 10 Macs $249 / Unlimited $299 once)**: https://snapapp.im/teams
- **Embeddable Web Annotator SDK (24 KB gzipped, $199 once)**: https://snapapp.im/annotate

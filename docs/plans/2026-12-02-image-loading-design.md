# Faster, smoother image loading

Approved scope: responsive images matched to display size, eager priority loading for important photos, short opacity fades, and stable existing image frames. Preserve first-party image delivery and fallback behavior. Reuse Image and ExternalImg; avoid a CDN overhaul.

Validation: image fallback/cached-load unit tests, affected component tests, typecheck, production build, Chrome desktop/mobile checks, and live deployment verification. Measure image payloads against the existing 3000px news image shown at 212px.

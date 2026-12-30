# Preserve event artwork reuse acceptance

Approved by the workspace owner in this chat on 17 November 2026: “Approve the narrow scanner fix”.

## Problem

The event image auditor includes event_count in its evidence hash. A changing reuse cluster count can produce another review for the same event, URL and image bytes. The queue has repeatedly reopened already accepted programme and attributed archive illustrations.

## Decision

For IMAGE_CONTENT_REUSED only, recognize an existing accepted decision for the same event, exact image URL and valid SHA256 content hash even when only event_count changes. Keep the current count in the evidence. Preserve the exact evidence-hash comparison for all findings and for legacy compatibility. Incomplete or unexpected evidence does not gain the fallback.

Changed URLs or bytes still require review. Technical failures, missing images, MIME, dimensions and resolution continue to be evaluated and recorded independently. This does not make a technical pass or certify event occurrence, attendance or participant identities.

## Alternatives

Continuing to review count-only changes recreates completed work. Suppressing all reuse for a publisher or movement would improperly accept other assets. The scoped acceptance comparison preserves the existing decision boundary for a particular asset and event.

## Verification and rollout

Test count-only changes, changed assets, malformed evidence, unknown evidence fields, other issue codes, and prior accepted evidence. Check persistence order so new technical observations and separate failure findings are retained. Compare the shared workspace file with deployed version 116 before editing. Preserve every deployed relative dependency and authentication setting when deploying the narrow change. Keep the prior deployed bundle for rollback and verify the deployed source after deployment.

export const TAP_TARGET_MIN_CSS_PX = 24;

export const TAP_TARGET_APPROXIMATION_NOTE =
  'Automated approximation of WCAG 2.2 AA (SC 2.5.8, 24×24 CSS px with inline text & spacing exceptions) — not a full compliance result.';

export interface TapTargetBox {
  id?: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  isInlineInText?: boolean;
}

export interface TapTargetEvaluationSummary {
  totalTapTargets: number;
  smallTapTargets: number;
  exemptInlineTapTargets: number;
  exemptSpacingTapTargets: number;
  passingTapTargets: number;
}

function circleIntersectsRect(
  cx: number,
  cy: number,
  radius: number,
  rect: TapTargetBox,
): boolean {
  const closestX = Math.max(rect.left, Math.min(cx, rect.right));
  const closestY = Math.max(rect.top, Math.min(cy, rect.bottom));
  const dx = cx - closestX;
  const dy = cy - closestY;
  // Strict inequality so touching cleanly at 12px radius (24px diameter) passes spacing clearance
  return dx * dx + dy * dy < radius * radius - 1e-6;
}

function circlesIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  diameter: number,
): boolean {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy < diameter * diameter - 1e-6;
}

/**
 * Evaluates WCAG 2.2 AA SC 2.5.8 (24×24 CSS px minimum) as an automated geometry approximation:
 * - Targets with width >= 24 && height >= 24 pass directly.
 * - Undersized targets that are inline links within running text pass via the Inline exception.
 * - Other undersized targets pass via the Spacing exception when a centered 24px diameter circle
 *   does not intersect any other target's bounding box or any other undersized target's 24px circle.
 */
export function evaluateTapTargets(
  rawTargets: TapTargetBox[],
  minSizePx = TAP_TARGET_MIN_CSS_PX,
): TapTargetEvaluationSummary {
  const targets = rawTargets.filter(
    (t) =>
      Number.isFinite(t.width) &&
      Number.isFinite(t.height) &&
      t.width > 0 &&
      t.height > 0,
  );

  const radius = minSizePx / 2;
  const centers = targets.map((t) => ({
    cx: Number.isFinite(t.left) && Number.isFinite(t.right) ? (t.left + t.right) / 2 : t.left + t.width / 2,
    cy: Number.isFinite(t.top) && Number.isFinite(t.bottom) ? (t.top + t.bottom) / 2 : t.top + t.height / 2,
    isUndersized: t.width < minSizePx || t.height < minSizePx,
    normalized: {
      ...t,
      right: Number.isFinite(t.right) ? t.right : t.left + t.width,
      bottom: Number.isFinite(t.bottom) ? t.bottom : t.top + t.height,
    },
  }));

  let smallTapTargets = 0;
  let exemptInlineTapTargets = 0;
  let exemptSpacingTapTargets = 0;

  for (let i = 0; i < centers.length; i++) {
    const cur = centers[i];
    if (!cur.isUndersized) {
      continue;
    }

    if (cur.normalized.isInlineInText) {
      exemptInlineTapTargets += 1;
      continue;
    }

    let hasClearance = true;
    for (let j = 0; j < centers.length; j++) {
      if (i === j) continue;
      const other = centers[j];
      // Inline text links can still block spacing if physically overlapping a button's 24px circle
      if (circleIntersectsRect(cur.cx, cur.cy, radius, other.normalized)) {
        hasClearance = false;
        break;
      }
      if (
        other.isUndersized &&
        !other.normalized.isInlineInText &&
        circlesIntersect(cur.cx, cur.cy, other.cx, other.cy, minSizePx)
      ) {
        hasClearance = false;
        break;
      }
    }

    if (hasClearance) {
      exemptSpacingTapTargets += 1;
    } else {
      smallTapTargets += 1;
    }
  }

  return {
    totalTapTargets: centers.length,
    smallTapTargets,
    exemptInlineTapTargets,
    exemptSpacingTapTargets,
    passingTapTargets: Math.max(0, centers.length - smallTapTargets),
  };
}

import { extractSalaryFromText } from '../normalize/salary.js';
import type { JobDraft } from '../types.js';

/** Loose record type for raw ATS JSON. */
export type Raw = Record<string, any>;

export const asRecord = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
export const asArray = (v: unknown): Raw[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Raw[]) : []);

/** Fill derived fields every adapter wants: remote flag from locations, salary fallback from description. */
export function finishDraft(d: JobDraft): JobDraft {
    const remote = d.remote || d.workplaceType === 'remote' || d.locations.some((l) => l.remote);
    return {
        ...d,
        remote,
        workplaceType: d.workplaceType ?? (remote ? 'remote' : null),
        location: d.location ?? d.locations[0]?.raw ?? null,
        salary: d.salary ?? extractSalaryFromText(d.description),
    };
}

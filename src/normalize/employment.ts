import type { EmploymentType, WorkplaceType } from '../types.js';

/** Rule-based mapping of ATS employment-type labels onto a small enum. */
export function normalizeEmploymentType(value: unknown): EmploymentType | null {
    if (typeof value !== 'string' || !value.trim()) return null;
    const v = value.toLowerCase().replace(/[^a-z]/g, '');
    if (/fulltime|permanent|regular/.test(v)) return 'full_time';
    if (/parttime/.test(v)) return 'part_time';
    if (/intern|apprentice|trainee|werkstudent|student/.test(v)) return 'internship';
    if (/contract|freelance|consultant/.test(v)) return 'contract';
    if (/temp|seasonal|fixedterm/.test(v)) return 'temporary';
    if (/volunteer/.test(v)) return 'volunteer';
    return 'other';
}

export function normalizeWorkplaceType(value: unknown): WorkplaceType | null {
    if (typeof value !== 'string') return null;
    const v = value.toLowerCase().replace(/[^a-z]/g, '');
    if (v.includes('remote')) return 'remote';
    if (v.includes('hybrid')) return 'hybrid';
    if (v.includes('onsite') || v.includes('office')) return 'onsite';
    return null;
}

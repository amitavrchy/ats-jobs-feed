import type { AtsAdapter, AtsName } from '../types.js';
import { ashby } from './ashby.js';
import { greenhouse } from './greenhouse.js';
import { lever } from './lever.js';
import { recruitee } from './recruitee.js';
import { smartrecruiters } from './smartrecruiters.js';
import { workable } from './workable.js';

export const ADAPTERS: Record<AtsName, AtsAdapter> = { greenhouse, lever, ashby, smartrecruiters, workable, recruitee };

export const getAdapter = (ats: AtsName): AtsAdapter => ADAPTERS[ats];

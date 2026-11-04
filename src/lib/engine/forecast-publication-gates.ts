import {ODDSMAKER_BO3_VERSION} from "./odds-maker-bo3";

/** A new, independently certified BO3 model may produce a NEW forecast for
 * a fixture which already has an older Elo version. It never mutates or
 * backdates the old prediction, and never records the same version twice.
 * Actual pregame time and team identity checks happen at the write site.
 */
export function shouldRecordForecastVersion(
  existing:ReadonlySet<string>|undefined,version:string,
):boolean{
  if(!version||existing?.has(version))return false;
  if(!existing?.size)return true;
  return version===ODDSMAKER_BO3_VERSION;
}

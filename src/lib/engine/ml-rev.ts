/**
 * The ML pipeline revision the runner's code registers versions under (`PIPELINE_REV` in
 * ml/cs2ml/models.py, stored as `ml_model_versions.params.rev`). The pipeline keeps only versions of
 * this revision, so after a bump there is no ML forecast until a `train` registers new ones; the
 * app's ML backup uses it to dispatch that train (2026-11-14: r4 had no version for ~6 h until a manual
 * train). Pinned to the Python constant by ml-rev.test.ts: bump both together.
 */
export const ML_PIPELINE_REV = "r4-2026-11-13";

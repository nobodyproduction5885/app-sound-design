import { canonical, updateRecipe, verifyWorkspace, type Recipe, type Workspace } from '../core/index.js';

/** A recovery export must not depend on the storage operation that just failed. */
export async function portableBytes(current: Workspace, draft: Recipe | null, pending: Workspace | null): Promise<Uint8Array> {
    // A failed transaction may include a new project or newly rendered audio. Keep that
    // exact snapshot instead of merging an older screen draft into it.
    const workspace = pending ?? (draft ? updateRecipe(current, draft) : current);
    await verifyWorkspace(workspace);
    return new TextEncoder().encode(canonical(workspace));
}

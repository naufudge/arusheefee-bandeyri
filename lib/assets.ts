// Asset register rules shared by the server and the pages.

/**
 * Assets still in the register. A completed neelan form sets isDeleted, and
 * those assets are left out of the register, exports, search and pickers.
 * Numbering and uniqueness checks deliberately don't use this.
 */
export const ACTIVE_ASSET = { isDeleted: false } as const;

/** Photos of an asset: Attachments on the asset's id. */
export const ASSET_PHOTO_FILE_TYPE = "asset_photo";

/** Most assets one bulk move takes. */
export const MOVE_ASSETS_MAX = 500;

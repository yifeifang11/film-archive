export type ClipVisibility = 'public' | 'private';
export type ClipStatus = 'processing' | 'draft' | 'published' | 'archived' | 'failed';
export type ClipAsset = 'full' | 'preview' | 'poster';
export type ClipPosition = {
    id: string;
    captured_date: string;
    captured_time: string | null;
};

export type ClipCard = ClipPosition & {
    visibility: ClipVisibility;
    poster_key: string;
    preview_key: string;
};

export type ClipDetail = Omit<ClipCard, 'preview_key'> & {
    full_key: string;
    description: string | null;
    camera: string | null;
};

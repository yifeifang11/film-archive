export type ClipVisibility = 'public' | 'private';
export type ClipStatus = 'processing' | 'draft' | 'published' | 'archived' | 'failed';
export type ClipAsset = 'full' | 'preview' | 'poster' | 'first';
export type ClipPosition = {
    id: string;
    captured_date: string;
    captured_time: string | null;
};

export type ClipCard = ClipPosition & {
    width: number;
    height: number;
    visibility: ClipVisibility;
    poster_key: string;
    preview_key: string;
    poster_timestamp_ms: number;
};

export type ClipDetail = Omit<ClipCard, 'preview_key' | 'poster_timestamp_ms' | 'width' | 'height'> & {
    first_key: string | null;
    full_key: string;
    description: string | null;
    city_label: string | null;
    camera_id: string | null;
    camera: string | null;
};

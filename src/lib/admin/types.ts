export type PhotoStatus = 'draft' | 'published' | 'processing' | 'failed' | 'archived';

export type AdminPhoto = {
    id: string;
    visibility: 'public' | 'private';
    status: PhotoStatus;
    title: string | null;
    description: string | null;
    date_taken: string | null;
    frame_number: string | null;
    roll_id: string | null;
    roll_thumbnail: 0 | 1;
    uploaded_at: string;
    storage_action: 'public' | 'private' | 'delete' | null;
    people: string[];
};

export type BulkResult = { id: string; outcome: 'updated' | 'skipped' | 'failed'; detail?: string };

export type Camera = { id: string; manufacturer: string; model: string };
export type FilmStock = { id: string; manufacturer: string; name: string; iso: number };
export type Roll = { id: string; name: string; camera_id: string; film_stock_id: string };

export type Catalog = { cameras: Camera[]; filmStocks: FilmStock[]; rolls: Roll[]; people: string[] };
export type PhotoPage = { photos: AdminPhoto[]; hasNext: boolean };

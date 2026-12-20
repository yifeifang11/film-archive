import type { PublicPhoto } from './photos';

export const archiveOrigin = 'https://7seconds.space';

export const descriptions = {
    site: 'A personal archive of film photography and seven-second camcorder clips by Yifei Fang.',
    rolls: 'Browse Yifei Fang’s film photographs roll by roll, with camera and film stock details.',
    gallery: 'Search Yifei Fang’s film photographs and seven-second camcorder clips by camera, date, or description.',
    clips: 'Watch seven-second camcorder clips by Yifei Fang, grouped by month.',
};

export const website = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: '7 seconds',
    url: archiveOrigin + '/',
    description: descriptions.site,
};

export function photoSearchMetadata(photo: Pick<PublicPhoto, 'frame_number' | 'roll_name' | 'camera' | 'film_stock'>) {
    const frame = photo.frame_number === null ? null : `Frame ${photo.frame_number}`;
    const label = [photo.roll_name, frame].filter(Boolean).join(', ') || 'Film Photograph';
    const subject = frame
        ? `${frame}${photo.roll_name ? ` from ${photo.roll_name}` : ''}`
        : photo.roll_name ? `A film photograph from ${photo.roll_name}` : 'A film photograph';
    const equipment = [
        photo.camera && `with a ${photo.camera}`,
        photo.film_stock && `on ${photo.film_stock} film`,
    ].filter(Boolean).join(' ');
    return {
        title: `${label}${photo.film_stock ? ` — ${photo.film_stock}` : ''} | 7 seconds`,
        description: equipment
            ? `${subject}, photographed ${equipment}.`
            : `${subject} in the 7 seconds film photography archive.`,
    };
}

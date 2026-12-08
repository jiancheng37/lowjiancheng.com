/* ──────────────────────────────────────────────────────────────────────────
   off the keys — what fills the time away from a keyboard, one spread each:
   the photo on the left-hand page, a few lines on the right (on a phone, the
   writing starts under a smaller photo). About ninety words fit on a page;
   longer writing scrolls down within it. Photos live in public/off/ (or are a full address,
   for ones uploaded at /admin). These are the defaults: the live entries are
   edited at /admin and kept in the site's store (liveContent.ts).
   Blank lines in `body` start a new paragraph.
   A word can carry a picture: [pereira](@pereira.jpg | alex pereira.) shows
   pereira.jpg (from public/off/, or a full address) with that caption when
   the word is hovered or tapped (Notebook.tsx).
   ────────────────────────────────────────────────────────────────────────── */

export type Pastime = {
  label: string;
  photo: string;
  alt: string;
  caption: string;
  body: string;
};

export const OFF_KEYS: Pastime[] = [
  {
    label: 'music',
    photo: 'music.jpg',
    alt: 'Jian Cheng on stage at a keyboard',
    caption: 'stage nights.',
    body:
      'i listen to mostly pop, acoustic and hip-hop, the same few favourites on repeat. playing is the personal part: sitting at a piano and singing is the most therapeutic thing i know. for a while, everything else goes quiet.\n\nat nus i played in my residential college’s band, twice to a packed auditorium. the rehearsals, the wait backstage, the rush of a full room. nerve-racking both times, and some of my favourite uni memories, the kind i knew i’d miss even while they were happening.',
  },
  {
    label: 'overwatch',
    photo: 'gaming.jpg',
    alt: 'A Pharah figure from Overwatch',
    caption: 'justice rains.',
    body:
      'pharah main since the open beta. projectiles just made sense to me, something about leading a shot. my first ever income was boosting people up the ranks through carousell listings, a strange line for a resume, and a few teams asked me to play for them.\n\nmostly though, it was the people: the same group every week through secondary school, in a lobby until someone had to sleep. we don’t talk much now, but those nights still mean a lot. i’ve hung up the gloves, and it’s still the game i look back on most.',
  },
  {
    label: 'photography',
    photo: 'photography.jpg',
    alt: 'Mount Fuji above a quiet road',
    caption: 'fuji.',
    body:
      'i won $2,000 at a casino and, instead of doing anything sensible with it, bought a fujifilm x100v. it’s been with me since. favourite film sim: portra 400, warm and a little soft, the kind that makes ordinary light feel worth keeping.\n\ni couldn’t properly explain iso, shutter speed and aperture if you asked, and i don’t chase technical perfection. i just like pretty views, and a camera’s a good excuse to stop and look. not trying to be a photographer, just trying not to walk past the good bits.',
  },
  {
    label: 'formula 1',
    photo: 'formula1.jpg',
    alt: 'Jian Cheng in the stands at the Singapore Grand Prix',
    caption: 'marina bay, 2024.',
    body:
      'didn’t get it for years. it looked like cars going round a track, and then going round it again. in 2022 a friend of my dad’s had free tickets to the singapore gp, the whole family went, and something about being there stuck.\n\ni still can’t really explain why. it isn’t the engineering, i couldn’t tell you what most of the technical talk means. but i haven’t missed a qualifying or a race since, even the ones where nothing happens for fifty laps. a max and a lewis fan, i’ll admit.',
  },
  {
    label: 'mma',
    photo: 'mma.jpg',
    alt: 'Israel Adesanya after knocking out Alex Pereira at UFC 287',
    caption: 'ufc 287.',
    body:
      'i don’t train, and i have no illusions about how i’d do in a cage. i just follow the ufc closely, the build-up as much as the fights. a fight with real history behind it lands differently, and by the walkouts i’m usually far more invested than i have any right to be.\n\nfavourite moment watching live: ufc 287. [pereira](@pereira.jpg | alex “poatan” pereira.) had beaten [adesanya](@adesanya.jpg | “the last stylebender”) three times, twice in kickboxing and once in the octagon, and the story was basically written. then izzy knocked him out in the second round.',
  },
];

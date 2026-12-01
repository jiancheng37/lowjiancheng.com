/* ──────────────────────────────────────────────────────────────────────────
   thoughts — short notes, newest first.
   These are the defaults: the live list is edited at /admin and kept in the
   site's store (liveContent.ts), and this file is only what's shown when
   the store has nothing yet or can't be reached.
   `date` is shown as written (e.g. 'nov 2026').
   `soon` lists it greyed out with "soon" and it can't be opened; `hidden` leaves it off the list (a draft).

   `body` is plain text, with a few extras (Sheet.tsx draws them):
     a blank line                 starts a new paragraph (a single line break stays a line break)
     ## words                     a heading
     ![a caption](picture.jpg)    a picture, on a line of its own; put the file in public/thoughts/
     [some words](https://…)      a link
     *words*  **words**           italic, bold
     :::tiers                     a tier list, one tier a line, ending with :::
     s: one thing, another
     a: something else
     :::
   ────────────────────────────────────────────────────────────────────────── */

export type Thought = {
  date: string;
  title: string;
  body: string;
  soon?: boolean;
  hidden?: boolean;
};

export const THOUGHTS: Thought[] = [
  {
    date: 'dec 2026',
    title: 'my experience interviewing with stripe',
    body: '',
    soon: true,
  },
  {
    date: 'nov 2026',
    title: 'tier-listing swe interview types',
    body: `
it’s kind of insane how broad swe interviews are. one company asks you to reverse a linked list, another asks why you picked postgres two years ago. having sat through plenty of them, here’s my ranking of how well each interview type actually tells you whether someone will be good at the job.

## resume deep dive

most interviewers start with one, and i’ve had entire rounds dedicated to it. one project, followed all the way down: why this database, what broke, what you’d do differently. a few follow-up questions usually reveal how well you actually understood what you built. i think knowing your past projects and internships well is useful because explaining your work clearly shows how well you understood it, and being able to walk teammates through your decisions is a big part of the actual job.

## cs trivia

questions that test your understanding of computer science fundamentals, from databases and networks to operating systems and programming languages. it gets written off as memorisation, but i don’t think that’s entirely fair. there’s a difference between asking someone to recite a textbook definition and checking whether they understand the tools they use. autodesk asked me about the theory behind the tech i’d actually be working with during the internship, which made a lot of sense to me. even with ai handling more of the coding, these fundamentals still matter. if it suggests adding an index to fix a slow query, you should understand why that might help and what the trade-offs are. otherwise, you’re just accepting a plausible answer without being able to judge it.

## system design

you’re given a set of requirements and asked to design the architecture, explaining how the pieces fit together and the trade-offs behind your decisions. i do rate it quite highly. ai can write a lot of the code now, but someone still has to decide how the system should work. do we actually need a cache? what happens if two users claim the last voucher at the same time? what breaks when traffic spikes? those decisions shape whether the code you ship actually solves the problem.

that’s why i think this round is becoming even more relevant. writing the implementation is getting easier; knowing what to ask for, questioning the design, and understanding the consequences still takes judgement.

## pair programming

you work through a coding task alongside an interviewer, discussing your approach and writing code together. i can see why this was useful, especially before ai-assisted coding: you could assess someone’s coding habits, how clearly they explain their thinking, and how they work with another engineer. the collaboration side still matters, but i’m less convinced by watching someone write every line from scratch. when you regularly use ai to handle the implementation, you can get rusty on exact syntax without losing the ability to recognise good code or make sound decisions. i’d still value a round where you work through a problem together, but i think it needs to reflect how people actually build software now.

## ai-assisted coding

i’m on the fence about this one. i get the vision: ai is becoming part of how engineers work, so assessing how effectively you use it makes sense. can you give it useful context, recognise when it’s wrong, and take responsibility for what it produces?

but [poteto’s 2,500 prs in a month](https://www.youtube.com/watch?v=O_zcc6Xl12g) came from agents writing, verifying, and merging code themselves, supported by an environment built to make that reliable. that takes a different kind of skill from being handed an agent and a prompt for an hour. if building those systems is where things are heading, i wonder how much the current interview format actually captures.

p.s. during my round at stripe, my agent corrupted my files and i spent ten minutes waiting for it to sort itself out. so there’s that too.

## leetcode

lately, companies seem to be moving towards more practical rounds, but leetcode still came up in plenty of my interviews. it’s also one of the most predictable to prep for: grind enough problems and the patterns start repeating. which is exactly my issue with it. i don’t think it’s a particularly good measure of intelligence or even general problem-solving ability, because so much depends on whether you’ve seen a similar problem before. some solutions rely on a trick you’re unlikely to invent in twenty minutes, however capable you are.

there’s skill involved in recognising and applying those patterns, sure. but when preparation makes that much of a difference, i think the result says more about how much leetcode you’ve practised than how well you’ll do the job. i have yet to need the longest palindromic substring at work.

## other practical rounds

things like stripe’s bug squash, where you’re dropped into an unfamiliar codebase and asked to find and fix bugs, or integration rounds, where you read documentation and connect different systems. i rate these highly because they test things you actually do at work: navigate code you didn’t write, figure out why something’s broken, and learn enough about a tool to use it.

## so, the tier list

:::tiers
s: resume deep dive, system design, practical rounds
a: cs trivia
b: pair programming, ai-assisted coding
d: leetcode
:::
`,
  },
];

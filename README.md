# Steve's Robot Rush

**▶ Play now: https://herrhanch33.github.io/game1/**

A free 3D browser game. Steve, the little teal robot from the YouTube channel Steve Tests AI, leads a squad of robots
across a bridge. The squad shoots by itself: steer to aim.

- Shoot Glitch bots before they reach your squad (each one that gets through takes robots with it).
- Shoot the gates to push their numbers up. A red gate you shoot enough turns blue.
- Shoot barrels for power-ups (more robots, fire rate, power), and cages to free trapped robots.
- Grab the rows of coins and stay out of the way of the rolling saws.
- Orange blinking bots are bombs: shoot one and it blows up the bots around it. Big dark bots are brutes: they take a
  lot of hits and hurt a lot.
- Every bot you shoot fills the RAGE bar. When it is full the whole squad fires twice as hard for a few seconds.
- At the end, the giant Glitch Boss walks at you, stomps, and slams lightning on your side of the road. Step out of
  the red zone before it lands.
- Coins buy upgrades: a bigger starting squad, more laser damage, more coins.
- Steve's face in the corner reacts to everything that happens.

Controls: drag left and right, or use the arrow keys / A and D.
Add `?auto` to the address to watch an autopilot play (used for testing).

Built with plain JavaScript and [three.js](https://threejs.org) r170 (MIT licence, copied into `vendor/`).
Every model is built in code from simple shapes and all sounds are made with Web Audio, so there are no image,
model or audio files. Progress is saved in your browser. No build step: `index.html`, `style.css`, `game.js`.

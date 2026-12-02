# Steve's Robot Rush

A free 3D browser game. Steve, the little teal robot from the YouTube channel Steve Tests AI, leads a squad of robots
across a bridge. The squad shoots by itself: steer to aim.

- Shoot Glitch bots before they reach your squad (each one that gets through takes a robot with it).
- Shoot the gates to push their numbers up. A red gate you shoot enough turns blue.
- Shoot barrels for power-ups (more robots, fire rate, power), and cages to free trapped robots.
- At the end, the giant Glitch Boss walks at you and stomps. Take it down before it flattens your army.
- Coins buy upgrades: a bigger starting squad, more laser damage, more coins.

**Play:** https://herrhanch33.github.io/game1/

Controls: drag left and right, or use the arrow keys / A and D.
Add `?auto` to the address to watch an autopilot play (used for testing).

Built with plain JavaScript and [three.js](https://threejs.org) r170 (MIT licence, copied into `vendor/`).
Every model is built in code from simple shapes and all sounds are made with Web Audio, so there are no image,
model or audio files. Progress is saved in your browser. No build step: `index.html`, `style.css`, `game.js`.

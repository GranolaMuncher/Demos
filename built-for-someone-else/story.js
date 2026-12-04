// The script of one workday, driven by the in-game clock.
//
// Scheduled events (meetings, lunch, a birthday, an alarm test), random office
// noise (printer, grinder, laughter, notifications), coworkers who come over,
// and the character's inner voice reacting to what you do.
import * as THREE from 'three';
import { CHANNELS } from './data.js';
import { fmtClock } from './ui.js';

const M = (h, m = 0) => h * 60 + m;
const rand = (a, b) => a + Math.random() * (b - a);
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];

const DOORS = {
  stairs: new THREE.Vector3(-12.9, 0, -10.1),
  toilet: new THREE.Vector3(-12.9, 0, -0.1),
  closet: new THREE.Vector3(-12.9, 0, 11.1),
};

export function createStory(G) {
  const { S, ui, sources, setLevel, spike, player } = G;
  const thought = (t, ms) => ui.thought(t, ms);
  const msg = (from, t) => { ui.message(from, t); G.sfxAt('ping', 'myDesk'); ui.caption('notification'); };
  const near = (v, r) => Math.hypot(v.x - player.position.x, v.z - player.position.z) < r;
  const at = (v, text, opts) => ui.bubble(() => new THREE.Vector3(v.x, (v.y || 0) + 1.6, v.z), text, opts);
  const flags = {};
  const once = (k) => (flags[k] ? false : (flags[k] = true));

  // ------------------------------------------------------------ objective
  function baseObjective() {
    if (S.clock >= M(17)) return 'Go home (out past reception). Or stay a while: it’s finally quiet.';
    if (meetingOn() && S.clock >= M(10, 24)) return S.room === 'fishbowl' ? 'Sit through the sync. Look engaged.' : 'Go to the weekly sync in the Fishbowl.';
    if (lunchOpen() && !S.hasLunch) return 'Lunch. Yours is in the kitchen fridge.';
    if (S.hasLunch && !S.ate) return S.eating ? 'Eating your lunch\u2026 stay put.' : 'Eat somewhere. Sit at your desk, or go to a quiet room.';
    if (!S.myDesk) return flags.sawDana ? 'Find a free desk. There are two left.' : 'Find a desk. Hot-desking started this week.';
    return 'Work on the quarterly report at your desk.';
  }

  // ------------------------------------------------------------ meeting
  const meetingOn = () => S.clock >= M(10, 27) && S.clock < M(11, 10);
  let inMeetingSecs = 0;

  // ------------------------------------------------------------ lunch
  function lunchOpen() { return S.clock >= M(12) && S.clock < M(13, 30); }
  function takeLunch() {
    S.hasLunch = true;
    G.sfxAt('chairScrape', 'micro');
    ui.caption('fridge door');
    G.sayAtPlayer('*got your lunch*', { kind: 'sfx', ms: 1800 });
    ui.toast('Lunch', 'Find somewhere to eat it: your desk, or one of the quiet rooms.', 5000);
    thought(S.clock > M(12, 15) && S.clock < M(12, 45)
      ? 'Got it. Now get out before anyone hands me a paper plate.'
      : 'Got it. Now somewhere to eat it.');
  }
  let eatMin = 0, munchT = 0;

  // ------------------------------------------------------------ Sam's visits
  const sam = G.sam;
  let samState = 'home', samT = 0, samKind = 0, samRepath = 0;
  function samVisit(kind) {
    if (samState !== 'home' || S.shutdown) return;
    samKind = kind; samState = 'seek'; samT = 0; samRepath = 0;
    sam.typing = false;
  }
  function samGoHome() {
    samState = 'return';
    setLevel('sam', 0);
    G.walk(sam, sam.home, () => {
      sam.obj.position.copy(sam.home);
      sam.obj.rotation.y = sam.homeRy;
      sam.sit = true; sam.typing = true;
      samState = 'home';
    });
  }
  async function samArrive() {
    samState = 'talk';
    const dx = player.position.x - sam.obj.position.x, dz = player.position.z - sam.obj.position.z;
    sam.obj.rotation.y = Math.atan2(dx, dz);
    setLevel('sam', 1);
    if (S.headphones) {
      G.sfxAt('tap', 'sam');
      G.sayAtPlayer('*tap tap*', { kind: 'sfx', ms: 1600 });
      spike('people', 0.9);
      ui.caption('tap on the shoulder');
      G.say(sam, 'Hello? Earth to you!', { ms: 2200 });
      thought('Someone touched my shoulder. My whole body heard it.');
      await wait(1200);
    } else {
      spike('people', 0.55);
    }
    const lines = samKind === 1
      ? ['Hey! Got a sec? Quick question about the Henderson numbers.', [
          { text: '“Sure! What’s up?”', tag: 'MASK' },
          { text: '“Can you message me instead? I’m in the middle of something.”', tag: 'BE HONEST' }]]
      : ['Hey, quick one! You’re coming to drinks later, right? Everyone’s going!', [
          { text: '“Yeah, maybe! Sounds fun.”', tag: 'MASK' },
          { text: '“I’ll pass, I’m pretty wiped. Have fun though!”', tag: 'BE HONEST' }]];
    const choice = await ui.dialogue('Sam', lines[0], lines[1]);
    if (choice === 0) {
      S.energy -= 6;
      if (samKind === 1) {
        S.frozen = true;
        const talk = ['So basically…', 'and then finance said…', 'which is weird, right?', '…does that make sense?', 'anyway, that’s the context!'];
        for (const t of talk) { G.say(sam, t, { ms: 1500 }); spike('people', 0.12); await wait(1500); }
        S.frozen = false;
        S.report = Math.max(0, S.report - 0.02);
        thought('That was not quick. And now I’ve lost my place.');
      } else {
        G.say(sam, 'Yay! See you there!', { ms: 1800 });
        thought('I won’t go. Now I’ll have to explain that later too.');
      }
    } else {
      spike('people', 0.4);
      G.say(sam, samKind === 1 ? 'Oh! Ok… sorry, didn’t realise you were that busy.' : 'Aw, you never come! Next time!', { ms: 2600 });
      thought(samKind === 1 ? 'I asked for what I need. Why does it feel like I did something wrong?' : '“Never.” Right.');
    }
    await wait(1200);
    samGoHome();
  }
  async function samKnock(room) {
    samState = 'talk';
    setLevel('sam', 1);
    G.sfxAt('tap', 'sam');
    G.say(sam, '*knock knock*', { kind: 'sfx', ms: 1600 });
    ui.caption('knocking');
    spike('people', 0.45);
    await wait(900);
    G.say(sam, room === 'toilet' ? 'Sorry! Just… ping me when you’re out!' : 'You in here? Quick question!', { ms: 2600 });
    thought('Not even here.');
    await wait(2600);
    samGoHome();
  }
  function samTick(dt) {
    if (samState !== 'seek') return;
    samT += dt; samRepath -= dt;
    if (samT > 24) { samGoHome(); ui.message('Sam', 'nvm, figured it out!'); return; }
    const refuge = G.isRefuge(S.room) ? S.room : null;
    const goal = refuge ? DOORS[refuge] : S.seated ? S.seated.approach : player.position;
    const d = Math.hypot(goal.x - sam.obj.position.x, goal.z - sam.obj.position.z);
    if (d < (refuge ? 0.8 : 1.6)) {
      sam.path = null;
      if (refuge) samKnock(refuge); else samArrive();
      return;
    }
    if (samRepath <= 0) { samRepath = 1.0; G.walk(sam, goal.clone(), null); }
  }

  // ------------------------------------------------------------ party
  const party = G.party;
  // ------------------------------------------------------------ "quick call"
  async function quickCall(n) {
    if (S.ended || S.clock >= M(17)) return;
    if (ui.isDialogOpen() || S.shutdown || S.frozen) { setTimeout(() => quickCall(n), 4000); return; }
    msg('Priya (manager)', 'Can you hop on a quick call?');
    const choice = await ui.dialogue('Priya (manager)', n === 1
      ? 'Can you hop on a quick call? Just want to talk through the report.'
      : 'Can you hop on a quick call before you go? Won\u2019t take long!', [
      { text: '\u201cSure, joining now.\u201d', tag: 'MASK' },
      { text: '\u201cCould you message me instead? Calls are hard for me to do on the spot.\u201d', tag: 'BE HONEST' },
    ]);
    if (choice === 0) {
      S.energy -= 6;
      S.frozen = true;
      G.sfxAt('ping', 'myDesk');
      ui.caption('video call');
      const lines = ['Can you hear me?', 'You\u2019re on mute!', 'Sorry, go ahead', 'Can you turn your camera on?', 'So, quick one\u2026', 'Does that make sense?'];
      for (const t of lines) {
        G.sayAtPlayer(t, { ms: 1500 });
        spike('people', 0.18); spike('sound', 0.12);
        await wait(1400);
      }
      S.frozen = false;
      thought(n === 1 ? 'A \u201cquick call\u201d about something that fit in two lines of text.' : 'Twenty minutes. Camera on. Smiling the whole time.');
    } else {
      spike('people', 0.25);
      setTimeout(() => ui.message('Priya (manager)', n === 1 ? 'Oh, sure! Just thought it\u2019d be faster :)' : 'No worries, I\u2019ll write it up.'), 2500);
      thought(n === 1 ? 'Typed out, it takes her a minute. A surprise call would have taken me the rest of the hour.' : 'I asked. She said yes. I still feel like I\u2019m being difficult.');
    }
  }

  async function partyInvite() {
    const choice = await ui.dialogue('Jo’s birthday', 'Come have cake!! It’s Jo’s birthday, everyone’s here!', [
      { text: 'Stand at the edge, smile, clap along.', tag: 'MASK' },
      { text: '“Happy birthday Jo! I’m alright, thanks.” Keep walking.', tag: 'BE HONEST' },
    ]);
    if (choice === 0) {
      S.energy -= 7;
      S.frozen = true;
      spike('people', 0.6);
      thought('Smile. Clap. Count the seconds.');
      await wait(5500);
      S.frozen = false;
      thought('Done. Nobody noticed how hard that was. That’s the point of masking.');
    } else {
      spike('people', 0.3);
      G.say(party[0], 'Aw, not even a slice?', { ms: 2400 });
      thought('Now I’m the one who never joins in.');
    }
  }

  // ------------------------------------------------------------ fire alarm
  let alarm = null;
  async function fireAlarm() {
    G.sfxAt('paChime', 'pa');
    ui.toast('PA announcement', 'This is a test of the fire alarm system. Please do not evacuate.', 6000);
    ui.caption('PA chime');
    await wait(4200);
    if (S.ended) return;
    setLevel('alarm', 1);
    alarm = G.sfxAt('alarm', 'alarm');
    ui.caption('FIRE ALARM');
    thought('Make it stop make it stop make it stop', 5000);
    const watch = setInterval(() => {
      if (!sources.alarm.level) return clearInterval(watch);
      if (S.room === 'stairs' && once('alarmStairs')) thought('Heavy fire door. It\u2019s still there, but far away now.', 5000);
    }, 500);
    await wait(21000);
    alarm?.stop(); alarm = null;
    setLevel('alarm', 0);
    ui.caption('alarm stops');
    await wait(1500);
    G.say(G.dana, 'Ha, that was loud!', { ms: 2200 });
  }

  // ------------------------------------------------------------ 5pm
  function everyoneGoesHome() {
    for (const n of G.npcs) n.obj.visible = false;
    for (const id of Object.keys(sources)) if (/^(keys|cooler|kitchenTalk|reception|rob|sam|printer|grinder|micro|party|manager|meeting)/.test(id)) setLevel(id, 0);
    setLevel('fluoro', 0.12);
    setLevel('hum', 0.6);
    setLevel('ac', 0);
    setLevel('acAll', 0);
    sam.path = null; samState = 'gone';
  }

  // ------------------------------------------------------------ schedule
  const events = [
    { at: M(9, 0), fn: () => msg('Priya (manager)', 'Morning all! Weekly sync at 10:30 in the Fishbowl.') },
    { at: M(9, 26), until: M(10, 15), fn: () => samVisit(1) },
    { at: M(10, 24), until: M(10, 40), fn: () => { msg('Priya (manager)', 'Sync in 5, Fishbowl, everyone!'); } },
    { at: M(10, 27), until: M(11, 5), fn: () => { G.setGroupVisible('meeting', true); setLevel('manager', 0.6); setLevel('meeting2', 0.6); } },
    { at: M(10, 31), until: M(11, 5), fn: () => { setLevel('manager', 1); setLevel('meeting2', 1); } },
    { at: M(10, 46), until: M(11, 9), fn: () => { if (!flags.attended) { msg('Priya (manager)', 'Missed you at sync? Everything ok?'); thought('I know. I know.'); } } },
    { at: M(11, 10), fn: () => { G.setGroupVisible('meeting', false); setLevel('manager', 0); setLevel('meeting2', 0); flags.meetingDone = true; } },
    { at: M(12, 0), until: M(13, 0), fn: () => { msg('Calendar', 'Lunch'); } },
    { at: M(12, 5), until: M(13, 20), fn: () => { setLevel('micro', 1); ui.caption('microwave humming'); flags.fish = true;
      setTimeout(() => { setLevel('micro', 0); G.sfxAt('microwaveDing', 'micro'); ui.caption('microwave ding'); }, 3200); } },
    { at: M(12, 14), until: M(12, 40), fn: () => { G.setGroupVisible('party', true); G.cake.visible = true; setLevel('party', 0.7); setLevel('party2', 0.7); } },
    { at: M(12, 20), until: M(12, 40), fn: () => { setLevel('party', 1.3); setLevel('party2', 1.2); spike('sound', 0.2);
      const v = sources.party.voice; if (v?.in) G.audio.sfx.birthday(v); ui.caption('everyone singing Happy Birthday');
      for (let i = 0; i < 6; i++) setTimeout(() => G.say(party[i % party.length], pickOne(['HAPPY BIRTHDAY', '♪ to youuu ♪', 'HAPPY BIRTHDAY DEAR JOOO', '*clap clap clap*', 'WOOO']), { kind: 'loud', ms: 2400 }), i * 1600); } },
    { at: M(12, 46), fn: () => { G.setGroupVisible('party', false); G.cake.visible = false; setLevel('party', 0); setLevel('party2', 0); } },
    { at: M(13, 30), fn: () => { if (!S.hasLunch) { S.energy -= 8; thought('Skipped lunch. Again. It was easier than the kitchen.'); } } },
    { at: M(13, 32), until: M(15, 40), fn: () => { flags.ac = true; ui.caption('air conditioning kicks in'); } },
    { at: M(15, 45), fn: () => { flags.ac = false; } },
    { at: M(14, 28), until: M(14, 50), fn: () => fireAlarm() },
    { at: M(15, 12), until: M(16, 0), fn: () => samVisit(2) },
    { at: M(11, 42), until: M(12, 0), fn: () => quickCall(1) },
    { at: M(16, 18), until: M(16, 45), fn: () => quickCall(2) },
    { at: M(15, 50), until: M(16, 30), fn: () => msg('#general', 'Drinks after work, everyone welcome!! 🍻') },
    { at: M(16, 40), until: M(17, 0), fn: () => msg('Priya (manager)', 'Can you send the report before you head off?') },
    { at: M(17, 0), fn: async () => {
      await ui.timecard('5:00 PM', 'Most people head home.', everyoneGoesHome);
      thought('Quiet. Finally. This is when I could actually work.', 5000);
    } },
    { at: M(18, 30), fn: () => finish(true) },
  ];
  const ROB_CALLS = [[M(9, 45), M(10, 6)], [M(11, 30), M(11, 52)], [M(13, 50), M(14, 16)], [M(15, 30), M(16, 5)]];

  // ------------------------------------------------------------ randomness
  const timers = { printer: rand(12, 30), grinder: rand(8, 20), ping: rand(10, 20), laugh: rand(12, 25), phone: rand(30, 60), robTalk: 0, smell: 0 };
  const PINGS = [
    ['Sam', 'quick q, got a sec?'], ['IT', 'Mandatory password reset in 3 days'], ['#general', 'Whose lunch has been in the fridge since Monday??'],
    ['Dana', 'hey is it ok if I sit here again tomorrow? :)'], ['#random', 'anyone else’s wifi dropping?'],
    ['Calendar', 'Reminder: Team social, Thursday 6pm'], ['Sam', '?'], ['#general', 'Reply-all: thanks!'], ['Facilities', 'Reminder: clear desk policy. Please take everything home.'],
  ];

  // ------------------------------------------------------------ inner voice
  const THOUGHTS = {
    55: ['It’s fine. It’s fine.', 'Breathe. Just get through the next hour.', 'Everyone else seems fine.'],
    75: ['Too loud. Everything is too loud.', 'I can hear every keyboard in the room.', 'My skin feels too tight.', 'I can’t think in here.'],
    88: ['I need to get out of here.', 'Somewhere quiet. Now.', 'Please stop talking. Please.'],
  };
  const CH_THOUGHT = {
    light: 'The light keeps flickering. Can nobody else see it?',
    smell: 'Someone’s microwaved fish. It’s in my mouth.',
    temp: 'Why is it always freezing over here?',
    people: 'Too many people, too close.',
    sound: 'I can hear three conversations at once and none of them are mine.',
  };
  let band = 0, bandCool = 0, chCool = 10;
  let stimSeen = 0, stimCool = 0, phonesSecs = 0, refugeSecs = 0, refugeCool = 0, lastRoom = 'open';

  // ------------------------------------------------------------ tick
  function tick(dt) {
    if (S.ended) return;
    const c = S.clock;

    for (const e of events) {
      if (e.done || c < e.at) continue;
      e.done = true;
      if (e.until && c > e.until) continue;
      e.fn();
    }
    ui.setObjective(baseObjective());

    // ----- places and people you walk past
    if (!S.myDesk && G.dana && near(G.dana.obj.position, 3.2) && once('sawDana')) {
      G.say(G.dana, 'Oh hey! Was this yours? Hot-desking, right? Ha.', { ms: 3200 });
      spike('people', 0.3);
      thought('Someone’s at my desk. The quiet one, by the wall.');
    }
    if (!S.myDesk) for (const d of G.desks) if (d.booked && near(d.approach, 1.8) && once('sawBooked')) thought('Booked. Booked. Booked.');
    const A = G.desks.find((d) => d.freeKey === 'A'), Bd = G.desks.find((d) => d.freeKey === 'B');
    if (!S.myDesk && near(A.approach, 2.6) && once('nearA')) thought('That light is buzzing. Can nobody else hear it?');
    if (!S.myDesk && near(Bd.approach, 2.6) && once('nearB')) thought('Next to Rob. Rob takes his calls on speaker.');

    // refuges
    if (S.room !== lastRoom) {
      const r = G.roomById[S.room];
      if (r && r.kind === 'refuge') {
        if (once('room:' + r.id)) ui.toast(r.name, r.note, 6000);
        else ui.toast(r.name);
        ui.caption('door closes, office muffled');
      } else if (r && r.id === 'fishbowl' && meetingOn()) ui.toast('The Fishbowl', 'Glass on three sides. Everyone can see in.');
      lastRoom = S.room;
    }
    if (G.isRefuge(S.room) && !S.shutdown) {
      refugeSecs += dt;
      refugeCool -= dt;
      if (refugeSecs > 28 && refugeCool <= 0 && c < M(17)) {
        refugeCool = 55;
        msg(pickOne(['Priya (manager)', 'Sam']), pickOne(['where’d you go?', 'you around?', 'are you at your desk?']));
        spike('people', 0.15);
        thought(pickOne(['Five more minutes. Then back out there.', 'They’ll notice if I’m gone too long.']));
      }
    } else refugeSecs = 0;

    // ----- the meeting
    if (meetingOn() && S.room === 'fishbowl') {
      flags.attended = true;
      inMeetingSecs += dt;
      if (inMeetingSecs > 7 && S.clock > M(10, 33) && once('yourTurn')) {
        ui.dialogue('Priya (manager)', 'Let’s go round the room. How’s your week looking?', [
          { text: '“Good! All on track, nothing to flag.”', tag: 'MASK' },
          { text: '“Could I send my update in writing? Talking in a group is hard for me.”', tag: 'BE HONEST' },
        ]).then((ch) => {
          if (ch === 0) { S.energy -= 6; thought('Not true. But it’s over, and nobody looked at me for long.'); }
          else { spike('people', 0.5); G.say(G.manager, 'Oh. Sure. We do like to keep these interactive, though.', { ms: 3200 }); thought('I said it out loud. That cost something too.'); }
        });
      }
    }

    // ----- lunch + party
    S.eating = S.hasLunch && !S.ate && (!!S.seated || G.isRefuge(S.room)) && !S.shutdown;
    if (S.eating) {
      eatMin += dt / 0.75;
      S.eatProgress = Math.min(1, eatMin / 10);
      munchT -= dt;
      if (munchT <= 0) { munchT = 2.4; G.sayAtPlayer(pickOne(['*munch*', '*crunch*', '*nom*']), { kind: 'sfx', ms: 1300 }); }
      if (eatMin > 10) {
        S.ate = true; S.eating = false; S.eatProgress = null;
        ui.toast('Lunch eaten', '+6 energy');
        S.energy = Math.min(100, S.energy + 6);
        thought(G.isRefuge(S.room) ? 'Lunch on my own, somewhere quiet. Best twenty minutes of the day.' : 'Lunch at my desk. At least nobody asks me to join them.');
      }
    }
    if (G.cake.visible && near(G.cake.position, 6.5) && !ui.isDialogOpen() && !S.shutdown && once('partyInvite')) partyInvite();
    if (flags.fish) {
      const k = c < M(12, 40) ? Math.min(1, (c - M(12, 5)) / 6) : Math.max(0, 1 - (c - M(12, 40)) / 90);
      setLevel('fish', k);
      if (k <= 0) flags.fish = false;
    }
    setLevel('ac', flags.ac ? 1 : Math.max(0, sources.ac.level - dt * 0.2));
    setLevel('acAll', sources.ac.level);

    // ----- Rob's speakerphone
    const robOn = c < M(17) && ROB_CALLS.some(([a, b]) => c >= a && c < b);
    if (robOn && !flags.robWasOn) { G.sfxAt('phoneRing', 'rob', 2); ui.caption('phone ringing, then speakerphone'); }
    flags.robWasOn = robOn;
    setLevel('rob', robOn ? 1 : 0);
    timers.robTalk -= dt;
    if (timers.robTalk <= 0 && G.rob.voice) { timers.robTalk = rand(1.5, 4); G.rob.voice.talking = Math.random() < 0.72; }

    // ----- office noise
    if (c > M(8, 55) && c < M(17)) {
      for (const k of ['printer', 'grinder', 'laugh', 'phone']) timers[k] -= dt;
      if (timers.printer <= 0) {
        timers.printer = rand(30, 65);
        setLevel('printer', 1);
        G.sfxAt('printerRun', 'printer', 6);
        at(G.printerPos, '*whirr–clunk–whirr*', { kind: 'sfx', ms: 3000 });
        ui.caption('printer running');
        if (Math.random() < 0.35) setTimeout(() => { G.sfxAt('printerBeep', 'printer'); at(G.printerPos, 'BEEP BEEP BEEP', { kind: 'sfx', ms: 1800 }); ui.caption('printer jam beeping'); }, 6200);
        setTimeout(() => setLevel('printer', 0), 6500);
      }
      if (timers.grinder <= 0) {
        timers.grinder = lunchOpen() ? rand(18, 35) : rand(40, 80);
        setLevel('grinder', 1);
        G.sfxAt('grinder', 'grinder', 4.5);
        at({ x: 11.3, z: -13.4 }, '*GRRRRRRR*', { kind: 'sfx', ms: 2600 });
        ui.caption('coffee grinder');
        setTimeout(() => setLevel('grinder', 0), 4600);
      }
      if (timers.laugh <= 0) {
        timers.laugh = rand(14, 30);
        const src = pickOne(['cooler', 'kitchenTalk', ...(G.cake.visible ? ['party'] : [])]);
        G.sfxAt('laugh', src);
        if (sources[src].npc) G.say(sources[src].npc, 'HAHAHA', { kind: 'loud', ms: 1500 });
        ui.caption('loud laughter');
      }
      if (timers.phone <= 0) {
        timers.phone = rand(50, 100);
        G.sfxAt('phoneRing', 'reception', 2);
        ui.caption('reception phone');
      }
    }
    // notifications at your desk
    if (S.seated && c < M(17)) {
      timers.ping -= dt;
      if (timers.ping <= 0) {
        timers.ping = rand(16, 34);
        const [from, t] = pickOne(PINGS.concat(G.cake.visible ? [['#random', 'CAKE IN THE KITCHEN 🎂']] : []));
        msg(from, t);
        spike('sound', 0.2); spike('people', 0.12);
        G.sayAtPlayer('*ping*', { kind: 'sfx', ms: 1100 });
      }
    }

    // ----- inner voice
    bandCool -= dt; chCool -= dt;
    const L = S.load;
    const nb = L > 88 ? 88 : L > 75 ? 75 : L > 55 ? 55 : 0;
    if (nb > band && bandCool <= 0) { thought(pickOne(THOUGHTS[nb])); bandCool = 14; }
    if (nb < band - 0 && L < band - 8) band = nb; else if (nb > band) band = nb;
    if (L > 60 && chCool <= 0) {
      let dom = 'sound', dv = 0;
      for (const ch of CHANNELS) if (S.exp[ch.id] > dv) { dv = S.exp[ch.id]; dom = ch.id; }
      if (dv > 0.45) { thought(CH_THOUGHT[dom]); chCool = 30; }
    }
    if (L > 62 && once('tip')) ui.toast('Coping', 'H: headphones muffle sound. Hold F to stim. The stairwell, toilet and supply closet are quieter.', 8000);

    // ----- how people react to your coping
    stimCool -= dt;
    if (S.stim && S.nearPeople > 0) {
      stimSeen += dt;
      if (stimSeen > 2.2 && stimCool <= 0) {
        stimSeen = 0; stimCool = 26;
        const n = nearestNPC(4.5);
        if (n) { G.say(n, pickOne(['…you ok?', 'Are you alright?', 'Ha, what are you doing?', '*stares*']), { ms: 2200 }); spike('people', 0.4); }
        thought(once('stimSeen') ? 'They’re looking. Stop. Keep still.' : pickOne(['Keep still. Look normal.', 'It helps. I wish it didn’t have to be hidden.']));
      }
    }
    if (S.headphones && S.nearPeople > 0 && c < M(17)) {
      phonesSecs += dt;
      if (phonesSecs > 40 && once('phonesRude')) {
        const n = nearestNPC(5);
        if (n) { G.say(n, 'Headphones again? Antisocial much, haha.', { ms: 2800 }); spike('people', 0.35); thought('It’s not about you. It’s about the noise.'); }
      }
    }

    samTick(dt);
  }

  function nearestNPC(r) {
    let best = null, bd = r;
    for (const n of G.npcs) {
      if (!n.obj.visible) continue;
      const d = Math.hypot(n.obj.position.x - player.position.x, n.obj.position.z - player.position.z);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  // ------------------------------------------------------------ end of day
  function canLeave() { return S.clock >= M(17); }
  async function tryLeave() {
    if (canLeave()) { finish(false); return; }
    if (ui.isDialogOpen()) return;
    const { t, ap } = fmtClock(S.clock);
    const ch = await ui.dialogue('Leave early?', `It\u2019s ${t} ${ap}. Everyone will see you go.`, [
      { text: 'Stay. Leaving early means explaining why.', tag: 'STAY' },
      { text: 'Go home now. Say you weren\u2019t feeling well.', tag: 'LEAVE' },
    ]);
    if (ch === 0) { thought('Not yet. Just a few more hours.'); return; }
    S.leftEarly = S.clock;
    finish(false);
  }
  function finish(late) {
    if (S.ended) return;
    G.sfxAt('doorChime', 'door');
    const n = S.shutdowns;
    const pct = Math.round(S.report * 100);
    const e = Math.max(0, Math.round(S.energy));
    const hrs = S.maskMin / 60;
    const lines = [
      ['#ff7a5c', n === 0
        ? 'You never hit overload. You spent the whole day managing it so you wouldn’t.'
        : `The office tipped you into overload ${n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times'}. That’s ${n * 40} minutes you don’t remember.`],
      ['#e7c14a', S.refugeMin < 1
        ? 'You never hid. Holding it together in the open all day costs something too.'
        : `You spent ${Math.round(S.refugeMin)} minutes hiding in the stairwell, the toilet or the supply closet. They were the only quiet rooms.`],
      ['#d0648a', hrs < 0.25 ? 'You barely masked today.' : `You masked for about ${hrs < 1 ? Math.round(S.maskMin) + ' minutes' : hrs.toFixed(1).replace('.0', '') + ' hours'}: holding still, smiling, looking fine near other people.`],
      ['#4fa36b', !S.myDesk ? 'You never found a desk.' : pct >= 100
        ? (S.reportAfterFive > 0.15 ? 'The report is done. Most of it got written after 5pm, once everyone had left.' : 'The report is done. It took everything.')
        : `The report is ${pct}% done. You’ll finish it tonight, at home, where it’s quiet.`],
      ['#6aaee6', e > 50 ? `You have ${e}% left. Enough to cook dinner, maybe even call a friend.`
        : e > 25 ? `You have ${e}% left. Enough for toast. The friend can wait.`
          : `You have ${e}% left. You sit in the car for twenty minutes before you can drive home. Dinner is cereal. Tomorrow you’ll do it all again.`],
    ];
    if (S.leftEarly) {
      const { t, ap } = fmtClock(S.leftEarly);
      lines.unshift(['#e0a45a', `You left at ${t} ${ap}. You messaged Priya that you weren\u2019t feeling well. It\u2019s true, just not the way she\u2019ll think. Tomorrow someone will ask if you\u2019re feeling better.`]);
    }
    G.end({
      title: S.leftEarly ? 'You went home early.' : late ? 'You stayed late. The quiet was worth it.' : 'You made it home.',
      lines,
      closing: [
        'This office isn’t unusual. Open plan, hot desks, bright lights, a kitchen that smells of someone else’s lunch, a birthday you’re expected to join. It was built for one kind of worker: someone who can tune all of it out.',
        'For a lot of autistic, ADHD and otherwise neurodivergent people, none of it tunes out. The work was never the hard part. The office was.',
        'Most of the fixes are cheap. A quiet room that isn’t a toilet. Lights that don’t flicker. A desk you get to keep. Updates in writing instead of round the table. Headphones without anyone calling it rude. The option to work from home.',
        'Asking for them shouldn’t take a diagnosis, a disclosure or a fight.',
      ],
    });
  }

  function start() {
    G.sfxAt('doorChime', 'door');
    ui.caption('door chime');
    ui.setObjective(baseObjective());
    setTimeout(() => thought('Okay. Same as every day. Desk by the wall, headphones, start.', 5000), 900);
  }

  // Where the current objective wants you to go: drives the floating beacons
  // and the arrow at the edge of the screen.
  const V = (x, z) => new THREE.Vector3(x, 0, z);
  function targets() {
    if (S.ended || S.shutdown) return [];
    const c = S.clock;
    if (c >= M(17)) return [{ pos: V(15.5, 13.0), label: 'Go home' }];
    if (meetingOn() && S.room !== 'fishbowl') return [{ pos: V(-4.7, -8.6), label: 'Weekly sync' }];
    if (lunchOpen() && !S.hasLunch) return [{ pos: V(18.9, -12.1), label: 'Your lunch' }];
    if (S.hasLunch && !S.ate) {
      if (S.eating) return [];
      const t = [{ pos: V(-16.8, -9.6), label: 'Eat somewhere quiet' }, { pos: V(-16.8, 0.2), label: null }, { pos: V(-16.8, 11.2), label: null }];
      if (S.myDesk) t.unshift({ pos: S.myDesk.approach, label: 'Eat at your desk' });
      return t;
    }
    if (!S.myDesk) return G.desks.filter((d) => d.free).map((d) => ({ pos: d.approach, label: null }));
    if (!S.seated) return [{ pos: S.myDesk.approach, label: null }];
    return [];
  }

  return {
    start, tick, lunchOpen, takeLunch, canLeave, tryLeave, targets,
    onPickDesk(d) {
      thought(d.freeKey === 'A' ? 'It’s fine. It’s just a light.' : 'It’s fine. He’s not on a call right now.');
    },
    onHeadphones(on) {
      ui.caption(on ? 'headphones on' : 'headphones off');
      if (on && once('phonesOn')) thought('Better. Muffled. I can still feel the room, though.');
    },
    afterShutdown() { samState === 'seek' && samGoHome(); thought('Okay. Okay. Breathe.', 4000); },
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

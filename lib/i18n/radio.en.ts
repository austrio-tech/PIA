// What HQ says in the agent's ear, and what the agent answers: [n] when n locks are open, before the agent walks into room n.
// Spoken too: public/game/voice/<lang>/<mission>-<n>-hq.mp3 and -me.mp3. After changing a line, record it again (_instructor/game_lab/voices).
export const radio = {
  "01_variables_and_data_types": [
    {
      hq: "Agent, this is HQ. Only you can hear me. Tonight is your training. We have just cut the lights, so put your night vision on. The guards only have torches. The locks and the terminals still have power, and each lock opens when your Python is right. This room is empty. Go to the terminal and make yourself an agent card.",
      me: "Copy that, HQ. Card first, then the vault.",
    },
    {
      hq: "Next room: one guard, walking in circles around the crates. Wait in the doorway, where nobody sees you. When the torch turns away, go. The terminal in there switches off the lasers.",
      me: "One guard, one torch. I'll wait for my moment.",
    },
    {
      hq: "No guards in the next room, but there's a camera above you, watching the crates. Stay low until it looks the other way. The door at the far end has a scanner. Hack it with the screen on your arm.",
      me: "Low and slow. The camera won't even blink.",
    },
    {
      hq: "Careful now. A guard walks up and down along the far wall. Keep the crates between you, and don't run: guards hear running feet. There's a keypad on the door to your left. Your arm screen can talk to it.",
      me: "Understood. Quiet shoes tonight.",
    },
    {
      hq: "You're walking into the power room. One guard, and somebody has mixed up two wires in the fuse box. Fix them in the code, and the next door gets its power back.",
      me: "Swapped wires? Let me have a look.",
    },
    {
      hq: "The next room has one guard, and he's bored. Bored guards look around a lot. The door on the other side is tied to the guards' roster. Hack it, and somebody gets an early lunch.",
      me: "Lunch is on me, then.",
    },
    {
      hq: "This is the hard part, the great hall. Two guards, and a camera in the corner. Move from pillar to pillar, and never cross two lights at once. The last lock is at the far end, next to the vault.",
      me: "Pillar to pillar. I can see the vault from here.",
    },
    {
      hq: "The vault is open, and nobody is inside. Walk up to the main console and run your whole program. We're all watching.",
      me: "On my way. Let's see what I built.",
    },
  ],
  "02_numeric_types": [
    {
      hq: "Flight Director, this is HQ. A hacker wiped the flight computer and locked the whole launch complex. The rocket leaves tonight, and you're the only one who can bring it back. We cut the lights for you, so use your night vision. Seven stations have to say GO. The first one is fuel, in this room. Nobody is watching it yet.",
      me: "I hear you, HQ. Let's fill her up.",
    },
    {
      hq: "This is not training any more. The hacker's guards don't ask for cards. One of them circles the next room. The radio station stands at the glass, so look up: that's your rocket out there.",
      me: "She's beautiful. I'll get her talking.",
    },
    {
      hq: "One guard in the next room, close to the crates. The door behind him is linked to the crew's ready lights. Hack it from your arm, and he'll go and wave goodbye to the crew.",
      me: "Copy. I'll use the crates.",
    },
    {
      hq: "You're beside the silo now. One guard goes around the whole room, and there isn't much to hide behind. Watch a full round before you move. The staging station is at the glass.",
      me: "One full round. Then I go.",
    },
    {
      hq: "Small room, one guard, short rounds. You won't get much time. The laser door on the left runs on the countdown clock. Set the clock, and the lasers go out.",
      me: "Quick hands. Got it.",
    },
    {
      hq: "Two pairs of eyes in the next room: a guard and a camera. Let the guard walk away first, then mind the camera. The safety station is down by the glass.",
      me: "Guard first, camera second. Understood.",
    },
    {
      hq: "Last guard, and this one walks fast. Don't try to race him. The door on your left needs the navigation code. That's the last station, Flight Director.",
      me: "Last one. Let's put her on course.",
    },
    {
      hq: "All seven stations say GO. The control room is empty, and the launch console is yours. The whole Agency is listening. Start her up when you're ready.",
      me: "Copy, HQ. Bringing her to life.",
    },
  ],
};

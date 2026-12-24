/** 규칙 수치는 모두 여기에 둔다. 맵 1200×1200 기준. 바꾸면 BALANCE.md에 기록한다. */
export const CONFIG = {
  hideSeconds: 10,
  seekSeconds: 60,

  // 숨는 사람 (크기 z는 0~1)
  inflateIdle: 0.085,
  inflateMoving: 0.03,
  deflate: 0.8,
  radiusBase: 14,
  radiusPerSize: 34,
  hiderSpeed: 195,
  hiderSpeedLossPerSize: 95,
  noiseBase: 60,
  noisePerSize: 520,
  noiseExponent: 1.5,
  noiseInterval: 0.28,
  floatSpeedFactor: 0.35,
  floatDrift: 22,
  landBelow: 0.6,

  // 술래
  seekerSpeed: 170,
  seekerRadius: 16,
  seekerTurnRate: 9, // 초당 라디안
  viewDistance: 330,
  viewHalfAngle: 0.75, // 전체 약 86도
  nearSense: 62,
  floatingViewDistance: 520,
  needles: 5,
  pokeReach: 70,
  pokeHalfWidth: 6,
  pokeCooldown: 1.2,
  missStun: 0.7,
  touchReach: 4, // 두 몸이 이만큼 떨어져 있어도 닿은 것으로 본다

  // 잡힌 사람
  flySeconds: 2.3,
  flySpeed: 620,

  // 바람 유령
  ghostSpeed: 240,
  ghostNoiseCooldown: 10,
  ghostNoiseDistance: 120, // 다른 숨는 사람과 이 안에서는 가짜 소리를 낼 수 없다
  ghostNoiseSizeMin: 0.45, // 가짜 소리의 크기는 이 사이에서 무작위로 정한다
  ghostNoiseSizeMax: 0.95,

  moveDeadZone: 0.15,

  // 점수
  pointsPerSecond: 1,
  holdSize: 0.7, // 떠오르지 않고 이 크기 이상으로 버티면 초당 점수를 더 준다
  holdPointsPerSecond: 1,
  survivePoints: 10,
  catchPointsTotal: 60, // 숨는 사람 수로 나눈다

  // 한 게임
  maxPlayers: 8,
  minPlayers: 3, // 모자라면 컴퓨터 친구로 채운다
  maxRounds: 6,
  resultSeconds: 6,
};
export type GameConfig = typeof CONFIG;

export const TICK_RATE = 20;
export const DT = 1 / TICK_RATE;

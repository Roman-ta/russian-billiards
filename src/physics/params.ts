// Параметры физики. Все значения подобраны вместе с чемпионом в лаборатории; менять — только с прогоном тестов.

export interface PhysicsParams {
  /** Длина игрового поля по носикам резины, м */
  tableLength: number;
  /** Ширина игрового поля по носикам резины, м */
  tableWidth: number;
  /** Диаметр шара, м */
  ballDiameter: number;
  /** Масса шара, кг */
  ballMass: number;
  /** Высота носика резины в долях диаметра шара */
  cushionHeight: number;
  /** Створ угловой лузы — самое узкое место между губками, м */
  cornerMouth: number;
  /** Створ средней лузы, м */
  sideMouth: number;
  /** Закругление губки угловой лузы, м */
  cornerJawRadius: number;
  /** Закругление губки средней лузы, м */
  sideJawRadius: number;
  /** Раскрытие губок угловой лузы, градусы */
  cornerJawAngle: number;
  /** Раскрытие губок средней лузы, градусы */
  sideJawAngle: number;
  /** Где начинается провал угловой лузы относительно створа, м (+ глубже) */
  cornerShelf: number;
  /** Где начинается провал средней лузы относительно створа, м */
  sideShelf: number;
  /** Сколько шар должен провисеть над провалом, чтобы упасть, с */
  fallTime: number;
  /** Трение скольжения по сукну на тихом ходу */
  muSlide: number;
  /** Рост трения скольжения на каждый м/с проскальзывания */
  muSlideK: number;
  /** Сопротивление качению */
  muRoll: number;
  /** Затухание вращения вокруг вертикали */
  muSpin: number;
  /** Упругость шар–шар */
  eBall: number;
  /** Множитель трения шар–шар (отбросы) */
  ballFriction: number;
  /** «Пол» трения шар–шар */
  ballGrip: number;
  /** Упругость борта */
  eCushion: number;
  /** Трение шара о резину борта */
  muCushion: number;
  /** Трение шара о губки */
  muJaw: number;
  /** Скорость шара при силе 100 %, м/с */
  maxBallSpeed: number;
  /** Передача вращения от кия */
  spinEff: number;
  /** Насыщение вращения от кия: выше этой скорости шара вращение растёт с силой всё медленнее (но не убывает), м/с */
  spinFade: number;
  /** Снос битка при крайнем винте, градусы */
  squirt: number;
  /** Обычный подъём кия, градусы */
  cueElev: number;
  /** Предельный подъём кия для обычного удара, градусы */
  cueElevMax: number;
}

export function defaultParams(): PhysicsParams {
  return {
    tableLength: 3.55, tableWidth: 1.775,
    ballDiameter: 0.068, ballMass: 0.284,
    cushionHeight: 0.635,
    cornerMouth: 0.0725, sideMouth: 0.0825,
    cornerJawRadius: 0.006, sideJawRadius: 0.006,
    cornerJawAngle: 10, sideJawAngle: 0,
    cornerShelf: 0, sideShelf: 0.004, fallTime: 0.05,
    muSlide: 0.12, muSlideK: 0.005, muRoll: 0.012, muSpin: 0.012,
    eBall: 0.94, ballFriction: 1.0, ballGrip: 0.01,
    eCushion: 0.82, muCushion: 0.20, muJaw: 0.20,
    maxBallSpeed: 11, spinEff: 1.0, spinFade: 6.0, squirt: 0.5, cueElev: 2, cueElevMax: 25
  };
}

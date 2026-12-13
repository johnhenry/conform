import {createModel,equal,atLeast,sum} from '../model/index.mjs';

export const funds = () => {
  const model = createModel({
    values: { stocks: 50, bonds: 30, cash: 20 },
    bounds: { stocks: { min: 0 }, bonds: { min: 0 } }
  });
  const { stocks, bonds, cash } = model.refs;
  model.add(
    equal(sum([stocks, bonds, cash]), 100, { name: "Total budget" }),
    atLeast(cash, 10, { name: 'Cash reserve' }),
    equal(bonds, 30, { strength: 'weak' })
  );
  return model;
};

export const timeline = () => {
  const model = createModel({
    values: { start: 5, end: 20, duration: 15 },
    bounds: { start: { min: 0 }, end: { max: 60 }, duration: { min: 1 } }
  });
  const { start, end, duration } = model.refs;
  model.add(equal(duration, end.minus(start)));
  return model;
};

export const envelope = () => {
  const model = createModel({
    values: { attack: 100, hold: 600, release: 300 }
  });
  const { attack, hold, release } = model.refs;
  model.add(equal(sum([attack, hold, release]), 1000),
    atLeast(attack, 0), atLeast(hold, 0), atLeast(release, 0));
  return model;
};

export const crop = () => {
  const model = createModel({
    values: { width: 640, height: 360 },
    bounds: { width: { min: 160, max: 1280 } }
  });
  const { width, height } = model.refs;
  model.add(equal(height, width.times(9).dividedBy(16)));
  return model;
};

export const typography = () => {
  const model = createModel({
    values: { viewport: 800, heading: 36 },
    bounds: { viewport: { min: 320, max: 1600 } }
  });
  const { viewport, heading } = model.refs;
  model.add(equal(heading, viewport.dividedBy(40).plus(16)));
  return model;
};

export const tokens = () => {
  const model = createModel({ values: { unit: 4, gap: 12, padding: 24 } });
  const { unit, gap, padding } = model.refs;
  model.add(equal(gap, unit.times(3)), equal(padding, gap.times(2)));
  return model;
};

export const pricing = () => {
  const model = createModel({ values: { net: 100, tax: 20, gross: 120 } });
  const { net, tax, gross } = model.refs;
  model.add(equal(tax, net.times(0.2)), equal(gross, net.plus(tax)));
  return model;
};

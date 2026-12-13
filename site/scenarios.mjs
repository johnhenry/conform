import {constrain,equal,atLeast,total,prefer} from '../model/index.mjs';

export const funds = () => {
  const model = constrain({ stocks: 50, bonds: 30, cash: 20 }, {
    bounds: { stocks: { min: 0 }, bonds: { min: 0 } }
  });
  const { stocks, bonds, cash } = model.refs;
  model.add(
    total([stocks, bonds, cash], 100, { name: "Total budget" }),
    atLeast(cash, 10, { name: 'Cash reserve' }),
    prefer(equal(bonds, 30))
  );
  return model;
};

export const envelope = () => {
  const model = constrain({ attack: 100, hold: 600, release: 300 });
  const { attack, hold, release } = model.refs;
  model.add(total([attack, hold, release], 1000),
    atLeast(attack, 0), atLeast(hold, 0), atLeast(release, 0));
  return model;
};

export const tokens = () => {
  const model = constrain({ unit: 8, gap: 24, padding: 48 });
  const { unit, gap, padding } = model.refs;
  model.add(equal(gap, unit.times(3)), equal(padding, gap.times(2)));
  return model;
};

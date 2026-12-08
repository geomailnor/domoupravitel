// backend/src/utils/calculateCharges.js

export function round2(value) {
  return Math.round(value * 100) / 100;
}

export function calculateCharges(ap, rates, residentsCount, elevatorPayersCount) {
  // Хонорар на живущ или фиксиран за апартамент
  const manager_fee = rates.manager_fee_per_person
    ? round2(residentsCount * rates.manager_fee_rate)
    : rates.manager_fee_rate;

  // Ако е свободен (0 живущи), асансьорният ток и общият ток са 0.
  if (residentsCount === 0) {
    const elevatorFee = (ap.floor >= 3) ? rates.elevator_fee_rate : 0;

    return {
      elevator_fee: elevatorFee,
      elevator_power: 0,
      general_power: 0,
      fund_ro: rates.fund_ro_rate,
      intercom: rates.intercom_rate,
      manager_fee,
      total_amount: round2(
        elevatorFee + rates.fund_ro_rate + rates.intercom_rate + manager_fee
      )
    };
  }

  // Изчисляване за апартаменти с живущи
  const elevator_fee = round2(elevatorPayersCount * rates.elevator_fee_rate);
  const elevator_power = round2(elevatorPayersCount * rates.elevator_power_rate);
  const general_power = round2(residentsCount * rates.general_power_rate);
  const fund_ro = rates.fund_ro_rate;
  const intercom = rates.intercom_rate;

  return {
    elevator_fee,
    elevator_power,
    general_power,
    fund_ro,
    intercom,
    manager_fee,
    total_amount: round2(
      elevator_fee + elevator_power + general_power
      + fund_ro + intercom + manager_fee
    )
  };
}
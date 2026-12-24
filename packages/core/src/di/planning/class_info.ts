export function getBaseClass(func: NewableFunction): NewableFunction {
  return Object.getPrototypeOf(func.prototype).constructor;
}

/**
 * False only when it is certain that the class has no constructor of its own.
 *
 * A constructor with parameters shows in `length`. `constructor()` does not,
 * and neither do parameters with a default, so the source of the class
 * decides. A class compiled to an ES5 function says nothing: it counts as one
 * that has a constructor. Reading the source is slow: only for a message.
 */
function mayHaveOwnConstructor(func: NewableFunction): boolean {
  if (func.length > 0) {
    return true;
  }
  const source = Function.prototype.toString.call(func);
  return !source.startsWith("class") || source.includes("constructor");
}

/**
 * The class whose constructor runs with the arguments given to `func`: the
 * first one, from `func` up to `last`, that has a constructor.
 */
export function getConstructorOwner(
  func: NewableFunction,
  last: NewableFunction,
): NewableFunction {
  let owner = func;
  while (owner !== last && !mayHaveOwnConstructor(owner)) {
    owner = getBaseClass(owner);
  }
  return owner;
}

// Not getFunctionName: for a class without a name it returns the source code.
export function getClassName(func: NewableFunction): string {
  return func.name || "<anonymous>";
}

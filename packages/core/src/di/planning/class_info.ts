export function getBaseClass(func: NewableFunction): NewableFunction {
  return Object.getPrototypeOf(func.prototype).constructor;
}

// What the source of a class says about it never changes, and is slow to read.
const constructorInSource = new WeakMap<NewableFunction, boolean>();

/**
 * False only when it is certain that the class has no constructor of its own.
 *
 * A constructor with parameters shows in `length`. `constructor()` does not,
 * and neither do parameters with a default, so the source of the class
 * decides. A class compiled to an ES5 function says nothing: it counts as one
 * that has a constructor.
 */
function mayHaveOwnConstructor(func: NewableFunction): boolean {
  if (func.length > 0) {
    return true;
  }
  let result = constructorInSource.get(func);
  if (result === undefined) {
    const source = Function.prototype.toString.call(func);
    result = !source.startsWith("class") || source.includes("constructor");
    constructorInSource.set(func, result);
  }
  return result;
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

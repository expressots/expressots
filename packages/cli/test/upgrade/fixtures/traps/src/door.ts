/** The .env of this project says DOOR=open, and v4 reads that after this line. */
export const IS_SHUT = process.env.DOOR !== "open";

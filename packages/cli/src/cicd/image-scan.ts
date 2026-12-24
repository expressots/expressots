import { action } from "./actions";
import { image } from "./images";
import { INFORMATIVE } from "./project-checks";

/**
 * The npm that the official Node.js images bring. The application does not run
 * it, and only a newer image can fix what is in it, so the list has it and the
 * step that stops the pipeline does not.
 */
const NPM_OF_THE_IMAGE = "usr/local/lib/node_modules/npm";

const WHY_NOT_NPM = [
	"Without the npm of the base image, which the application does not run and",
	"only a newer base image can fix. The list above has it.",
];

/**
 * The image that this run pushed, by its digest. It needs the steps `meta` and
 * `build` in the same job. The first tag is there for the name of the image,
 * which it has in lower case, as a registry wants it.
 */
const PUSHED =
	"${{ fromJSON(steps.meta.outputs.json).tags[0] }}@${{ steps.build.outputs.digest }}";

/** The steps that scan the image on GitHub, before a job deploys it. */
export const githubImageScan = (condition = ""): Array<string> => {
	const when = condition ? `\n        if: ${condition}` : "";
	return [
		`      # ${INFORMATIVE}
      - name: List the weaknesses of the pushed image${when}
        uses: ${action("aquasecurity/trivy-action")}
        with:
          image-ref: ${PUSHED}
          format: 'table'
          severity: 'HIGH,CRITICAL'
          exit-code: '0'
`,
		`${WHY_NOT_NPM.map((line) => `      # ${line}\n`).join("")}      - name: Stop for a critical weakness that a newer version fixes${when}
        uses: ${action("aquasecurity/trivy-action")}
        with:
          image-ref: ${PUSHED}
          format: 'table'
          severity: 'CRITICAL'
          ignore-unfixed: true
          skip-dirs: '${NPM_OF_THE_IMAGE}'
          exit-code: '1'
`,
	];
};

/** The same on Azure, in the job that built and pushed the image. */
export const azureImageScan = (): string => {
	const scan = `docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v trivy-cache:/root/.cache ${image("aquasec/trivy")} image`;
	// Docker@2 puts the registry of the service connection before the name.
	const find = `image=$(docker images --format '{{.Repository}}:{{.Tag}}' | grep -E '(^|/)$(imageName):$(Build.BuildId)$' | head -n 1)`;
	const step = (options: string, name: string) => `          - script: |
              ${find}
              ${scan} ${options} "$image"
            displayName: '${name}'
`;
	return `          # ${INFORMATIVE}
${step("--severity HIGH,CRITICAL --exit-code 0", "List the weaknesses of the pushed image")}
${WHY_NOT_NPM.map((line) => `          # ${line}\n`).join("")}${step(
		`--severity CRITICAL --ignore-unfixed --skip-dirs ${NPM_OF_THE_IMAGE} --exit-code 1`,
		"Stop for a critical weakness that a newer version fixes",
	)}`;
};

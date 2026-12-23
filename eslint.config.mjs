import js from "@eslint/js";
import globals from "globals";
import json from "@eslint/json";
import css from "@eslint/css";
import { defineConfig } from "eslint/config";


export default defineConfig([
    { ignores: ["package-lock.json", "._*"] },
    { files: ["**/*.{js,mjs,cjs}"], plugins: { js }, extends: ["js/recommended"] },
    { files: ["**/*.{js,mjs,cjs}"], languageOptions: { globals: globals.browser } },
    { files: ["server.js", "test/**/*.js"], languageOptions: { globals: Object.assign({}, globals.browser, globals.node) } },
    { files: ["**/*.json"], plugins: { json }, language: "json/json", extends: ["json/recommended"] },
    { files: ["**/*.css"], plugins: { css }, language: "css/css", extends: ["css/recommended"] },
    {
        files: ["**/*.{js,mjs,cjs}"],
        rules: {
            indent: ["error", 4]
        }
    }
]);
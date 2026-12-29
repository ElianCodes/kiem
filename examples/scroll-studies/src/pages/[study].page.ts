import { exhibition, slugs } from '../studies.js'

export const paths = () => slugs.map(study => ({ study }))
export const load = ({ params }: { params: { study: string } }) => exhibition(params.study)

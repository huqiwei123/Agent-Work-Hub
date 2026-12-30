import { launch } from '../../packages/office'
import Editor from './Editor.vue'
import { blank, openFile } from './files'
import './word.css'

launch({ id: 'word', editor: Editor, blank, openFile })

import { launch } from '../../packages/office'
import Editor from './Editor.vue'
import { blank, openFile } from './files'
import './excel.css'

launch({ id: 'excel', editor: Editor, blank, openFile })
